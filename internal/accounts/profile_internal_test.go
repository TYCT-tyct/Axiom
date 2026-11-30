package accounts

import (
	"testing"
	"time"
	"uuid"
)

// TestUUIDV7Time: the leading 48 bits are Unix milliseconds, and any other version has no time to read.
func TestUUIDV7Time(t *testing.T) {
	t.Parallel()
	v7 := uuid.MustParse("018f3b9c-1234-7abc-8def-0123456789ab")
	want := time.UnixMilli(0x018f3b9c1234).UTC()
	if got := uuidV7Time(v7); got == nil || !got.Equal(want) {
		t.Errorf("v7: %v, want %v", got, want)
	}
	if got := uuidV7Time(uuid.MustParse("018f3b9c-1234-4abc-8def-0123456789ab")); got != nil {
		t.Errorf("v4: %v, want none", got)
	}
}
