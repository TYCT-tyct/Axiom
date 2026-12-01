// Package iplocation names the place an IP address is in, from a database file on this machine: no address ever leaves
// the node to be looked up. The file is a MaxMind-format city database (DB-IP City Lite, or any GeoLite2-City
// compatible file), read at startup from AXIOM_IP_LOCATION_DB. Without the variable every address reads as unknown, so
// the feature costs a deployment nothing until it fetches the file (README.md).
package iplocation

import (
	"errors"
	"fmt"
	"io/fs"
	"net/netip"
	"strings"

	"github.com/oschwald/maxminddb-golang/v2"

	"axiom/internal/platform/config"
)

// PathVar names the database file. It is spelled here, where it is read, so the startup error and the documentation
// agree.
const PathVar = "AXIOM_IP_LOCATION_DB"

// Config is where the database file is; the zero value turns the feature off.
type Config struct{ Path string }

// ReadConfig reads the path from env. Unset or empty means off.
func ReadConfig(env *config.Env) Config { return Config{Path: env.String(PathVar, "")} }

// Resolver looks addresses up in the database. It is safe for concurrent use, and a nil one is the feature off.
type Resolver struct{ db *maxminddb.Reader }

// Open maps the configured file. A configured path that cannot be read as a MaxMind database is an error here, at
// startup, not a city that quietly never shows: the error names the variable and the reason, never the path. An empty
// path opens nothing and every lookup answers unknown.
func Open(c Config) (*Resolver, error) {
	if c.Path == "" {
		return &Resolver{}, nil
	}
	db, err := maxminddb.Open(c.Path)
	if err != nil {
		return nil, fmt.Errorf("%s: %s", PathVar, openFailure(err))
	}
	return &Resolver{db: db}, nil
}

func openFailure(err error) string {
	switch {
	case errors.Is(err, fs.ErrNotExist):
		return "the file does not exist"
	case errors.Is(err, fs.ErrPermission):
		return "the file cannot be read"
	}
	return "not a readable MaxMind database (a truncated download looks like this)"
}

// Close releases the mapping. The node holds it for its whole life, so only tests call it.
func (r *Resolver) Close() error {
	if r == nil || r.db == nil {
		return nil
	}
	return r.db.Close()
}

// Attribution is the credit the database's licence asks to be shown wherever its places are (MaxMind's GeoLite2 EULA,
// DB-IP's CC BY 4.0), by the type the file names itself; empty for a database whose licence asks for none and for no
// database. The console shows it beside the device list.
func (r *Resolver) Attribution() string {
	if r == nil || r.db == nil {
		return ""
	}
	switch kind := r.db.Metadata.DatabaseType; {
	case strings.HasPrefix(kind, "GeoLite2"):
		return "This product includes GeoLite2 Data created by MaxMind, available from https://www.maxmind.com."
	case strings.HasPrefix(kind, "DBIP"):
		return "IP Geolocation by DB-IP (https://db-ip.com)."
	}
	return ""
}

// Place is where an address is, spelled in both of the console's languages. The zero value is unknown.
type Place struct{ zh, en string }

// Known reports whether the database named a place.
func (p Place) Known() bool { return p.zh != "" || p.en != "" }

// Label is the place in lang (zh or anything else for English), or the language's word for unknown.
func (p Place) Label(lang string) string {
	zh := strings.HasPrefix(lang, "zh")
	switch {
	case zh && p.zh != "":
		return p.zh
	case !zh && p.en != "":
		return p.en
	case zh:
		return "未知"
	}
	return "Unknown"
}

// Lookup is the place of addr. A private, loopback, link-local or unspecified address, an address the database does
// not map and a record that cannot be decoded are all unknown: a place that does not show must never fail what shows
// it.
func (r *Resolver) Lookup(addr netip.Addr) Place {
	if r == nil || r.db == nil {
		return Place{}
	}
	addr = addr.Unmap().WithZone("")
	if !addr.IsGlobalUnicast() || addr.IsPrivate() {
		return Place{}
	}
	var rec cityRecord
	if result := r.db.Lookup(addr); !result.Found() || result.Decode(&rec) != nil {
		return Place{}
	}
	return rec.place()
}

// LookupNetwork is the place of a network or address in text, as a notice stores it (`203.0.113.0/24`): its first
// address stands for it, which is how coarse the notice's own grouping already is.
func (r *Resolver) LookupNetwork(text string) Place {
	if prefix, err := netip.ParsePrefix(text); err == nil {
		return r.Lookup(prefix.Addr())
	}
	addr, err := netip.ParseAddr(text)
	if err != nil {
		return Place{}
	}
	return r.Lookup(addr)
}

// cityRecord is the part of a city record the labels use; DB-IP and GeoLite2 write it alike.
type cityRecord struct {
	Country struct {
		ISOCode string            `maxminddb:"iso_code"`
		Names   map[string]string `maxminddb:"names"`
	} `maxminddb:"country"`
	Subdivisions []struct {
		Names map[string]string `maxminddb:"names"`
	} `maxminddb:"subdivisions"`
	City struct {
		Names map[string]string `maxminddb:"names"`
	} `maxminddb:"city"`
}

// place spells the record in both languages: the city, else the first subdivision, else the country. A place outside
// mainland China also names its country, since a bare city is ambiguous there; inside it the city is what a user
// recognizes. The Chinese label uses Chinese names only: when a name it needs has none (DB-IP Lite names no city or
// subdivision in Chinese), the whole label is the English one, because "美国Mountain View" reads worse than either.
func (c cityRecord) place() Place {
	var region map[string]string
	if len(c.Subdivisions) > 0 {
		region = c.Subdivisions[0].Names
	}
	en, _ := spell("en", c.Country.ISOCode, c.Country.Names, region, c.City.Names, func(country, specific string) string { return specific + ", " + country })
	zh, complete := spell("zh-CN", c.Country.ISOCode, c.Country.Names, region, c.City.Names, func(country, specific string) string { return country + specific })
	if !complete {
		zh = en
	}
	return Place{zh: zh, en: en}
}

// spell joins the names in lang that the label shows; complete is false when one of them is only known in English.
func spell(lang, code string, country, region, city map[string]string, join func(country, specific string) string) (label string, complete bool) {
	where := city
	if len(where) == 0 {
		where = region
	}
	specific, specificOK := pick(where, lang)
	countryName, countryOK := pick(country, lang)
	switch {
	case specific == "":
		return countryName, countryOK
	case code == "CN" || countryName == "" || specific == countryName:
		return specific, specificOK
	}
	return join(countryName, specific), specificOK && countryOK
}

// pick is the name in lang, else the English one with false; an empty set has neither.
func pick(names map[string]string, lang string) (string, bool) {
	if n := names[lang]; n != "" {
		return n, true
	}
	return names["en"], false
}
