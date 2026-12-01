// Package iplocationtest writes the smallest MaxMind DB the reader accepts, so tests of the places an address is in need
// no binary fixture and no real database.
package iplocationtest

import (
	"bytes"
	"encoding/binary"
	"math"
	"net/netip"
	"os"
	"path/filepath"
	"testing"

	"axiom/internal/platform/iplocation"
)

// The file has a search tree with 24-bit records, the 16-byte separator, a data section and the metadata
// (https://maxmind.github.io/MaxMind-DB/). Only the types a city record uses are encoded.

// Names is one level's name in English and in Chinese; an empty ZH is a database that has none, as DB-IP Lite has none
// for cities.
type Names struct{ EN, ZH string }

// Place is one city record as DB-IP and GeoLite2 write it; an empty Names leaves that level out.
type Place struct {
	Code            string
	Country, Region Names
	City            Names
}

// Record maps a network, IPv4 or IPv6, to a place.
type Record struct {
	Prefix string
	Place  Place
}

// Write saves a database of records and returns its path.
func Write(t testing.TB, records []Record) string { return WriteType(t, "Test-City", records) }

// WriteType is Write for a database of the given type, the name a vendor puts in the file's metadata
// (`GeoLite2-City`, `DBIP-City-Lite`).
func WriteType(t testing.TB, databaseType string, records []Record) string {
	t.Helper()
	path := filepath.Join(t.TempDir(), "city.mmdb")
	if err := os.WriteFile(path, buildDatabase(databaseType, records), 0o600); err != nil {
		t.Fatal(err)
	}
	return path
}

// Open is a resolver over a database of records, closed when the test ends.
func Open(t testing.TB, records []Record) *iplocation.Resolver {
	return OpenType(t, "Test-City", records)
}

// OpenType is Open for a database of the given type.
func OpenType(t testing.TB, databaseType string, records []Record) *iplocation.Resolver {
	t.Helper()
	r, err := iplocation.Open(iplocation.Config{Path: WriteType(t, databaseType, records)})
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() {
		if err := r.Close(); err != nil {
			t.Error(err)
		}
	})
	return r
}

// child is one side of a tree node: empty, another node or an offset in the data section.
type child struct {
	kind  byte // 0 empty, 1 node, 2 data
	index int
}

func buildDatabase(databaseType string, records []Record) []byte {
	nodes := [][2]child{{}}
	var data bytes.Buffer
	for _, r := range records {
		prefix := netip.MustParsePrefix(r.Prefix)
		raw, bits := prefix.Addr().As16(), prefix.Bits()
		if prefix.Addr().Is4() { // IPv4 lives under ::/96 in a database that holds both, not under ::ffff:0:0/96
			v4 := prefix.Addr().As4()
			raw, bits = [16]byte{12: v4[0], 13: v4[1], 14: v4[2], 15: v4[3]}, bits+96
		}
		nodes = insert(nodes, raw, bits, data.Len())
		data.Write(encodePlace(r.Place))
	}
	var out bytes.Buffer
	out.Write(searchTree(nodes))
	out.Write(make([]byte, 16))
	out.Write(data.Bytes())
	out.WriteString("\xAB\xCD\xEFMaxMind.com")
	out.Write(mapValue(
		kv{"node_count", uintValue(6, uint64(len(nodes)))}, kv{"record_size", uintValue(5, 24)}, kv{"ip_version", uintValue(5, 6)},
		kv{"database_type", str(databaseType)}, kv{"binary_format_major_version", uintValue(5, 2)},
		kv{"binary_format_minor_version", uintValue(5, 0)}, kv{"build_epoch", uintValue(9, 1)},
		kv{"languages", array(str("en"), str("zh-CN"))}, kv{"description", mapValue(kv{"en", str("test")})},
	))
	return out.Bytes()
}

// insert walks the first bits of raw down the tree, adding the nodes it lacks, and ends in the record at offset.
func insert(nodes [][2]child, raw [16]byte, bits, offset int) [][2]child {
	node := 0
	for i := range bits - 1 {
		side := int(raw[i/8]>>(7-i%8)) & 1
		if nodes[node][side].kind != 1 {
			nodes = append(nodes, [2]child{})
			nodes[node][side] = child{1, len(nodes) - 1}
		}
		node = nodes[node][side].index
	}
	last := int(raw[(bits-1)/8]>>(7-(bits-1)%8)) & 1
	nodes[node][last] = child{2, offset}
	return nodes
}

// searchTree is the nodes as 24-bit record pairs. A record below the node count is a node, the node count itself is no
// data, and above it is the data section's offset past the 16-byte separator.
func searchTree(nodes [][2]child) []byte {
	var out []byte
	count := len(nodes)
	for _, n := range nodes {
		for _, c := range n {
			value := count
			switch c.kind {
			case 1:
				value = c.index
			case 2:
				value = count + 16 + c.index
			}
			out = append(out, binary.BigEndian.AppendUint32(nil, u32(value))[1:]...)
		}
	}
	return out
}

func encodePlace(p Place) []byte {
	var fields []kv
	if p.City.EN != "" {
		fields = append(fields, kv{"city", mapValue(kv{"names", namesValue(p.City)})})
	}
	country := []kv{{"iso_code", str(p.Code)}}
	if p.Country.EN != "" {
		country = append(country, kv{"names", namesValue(p.Country)})
	}
	fields = append(fields, kv{"country", mapValue(country...)})
	if p.Region.EN != "" {
		fields = append(fields, kv{"subdivisions", array(mapValue(kv{"names", namesValue(p.Region)}))})
	}
	return mapValue(fields...)
}

func namesValue(n Names) []byte {
	fields := []kv{{"en", str(n.EN)}}
	if n.ZH != "" {
		fields = append(fields, kv{"zh-CN", str(n.ZH)})
	}
	return mapValue(fields...)
}

type kv struct {
	key   string
	value []byte
}

func mapValue(fields ...kv) []byte {
	out := control(7, len(fields))
	for _, f := range fields {
		out = append(out, str(f.key)...)
		out = append(out, f.value...)
	}
	return out
}

func array(items ...[]byte) []byte {
	out := append(control(0, len(items)), 11-7) // an extended type: its number less 7 follows the size
	for _, item := range items {
		out = append(out, item...)
	}
	return out
}

func str(s string) []byte { return append(control(2, len(s)), s...) }

// uintValue encodes an unsigned integer of the given MaxMind type (5 uint16, 6 uint32, 9 uint64) in its fewest bytes.
func uintValue(kind byte, v uint64) []byte {
	var full [8]byte
	binary.BigEndian.PutUint64(full[:], v)
	digits := bytes.TrimLeft(full[:], "\x00")
	if kind == 9 { // uint64 is an extended type
		return append(append(control(0, len(digits)), kind-7), digits...)
	}
	return append(control(kind, len(digits)), digits...)
}

// control is the type-and-size byte, with the size spilling into one extra byte from 29.
func control(kind byte, size int) []byte {
	if size < 29 {
		return []byte{kind<<5 | small(size)}
	}
	return []byte{kind<<5 | 29, small(size - 29)}
}

// small and u32 narrow a size or an index the fixtures keep far below the limit; a fixture that outgrows it is a bug.
func small(n int) byte {
	if n < 0 || n > math.MaxUint8 {
		panic("iplocationtest: a size does not fit one byte")
	}
	return byte(n)
}

func u32(n int) uint32 {
	if n < 0 || n > math.MaxUint32 {
		panic("iplocationtest: an index does not fit 32 bits")
	}
	return uint32(n)
}
