package accounts

import (
	"context"
	"fmt"
	"net/netip"
	"uuid"

	"axiom/internal/platform/pg"
)

// loginNetwork is the network a sign-in is told apart by: the /24 of an IPv4 address and the /48 of an IPv6 one. Coarser
// than the device list's group on purpose, so a home connection that hands out a new address does not mail its owner
// each time. ok is false for an address that was not recorded.
func loginNetwork(ip netip.Addr) (network netip.Prefix, ok bool) {
	if !ip.IsValid() {
		return netip.Prefix{}, false
	}
	ip = ip.Unmap()
	bits := 48
	if ip.Is4() {
		bits = 24
	}
	return netip.PrefixFrom(ip, bits).Masked(), true
}

// recordNewLocation records the notice that the user signed in from a network none of their earlier signed-in console
// sessions came from, in the transaction that issues the session, before the session's own row exists. A user with no
// earlier session, whose sessions recorded no address, or whose pending sign-in is the only one so far has nothing to
// compare with and is not told. The user's preference is read when the notice is dispatched, like every other kind.
func recordNewLocation(ctx context.Context, tx pg.Tx, n newSession, session uuid.UUID) error {
	network, ok := loginNetwork(n.ip)
	if !ok || n.surface != Console || n.level == levelPending {
		return nil
	}
	_, err := tx.Exec(ctx, `INSERT INTO accounts.user_notices(site_id,account_id,user_id,source,kind,value,detail)
 SELECT $1,$2,$3,$4,'new_location',0,$5::text
 WHERE EXISTS (SELECT 1 FROM accounts.sessions WHERE user_id=$3 AND surface='console' AND level<>'pending_mfa' AND ip IS NOT NULL)
 AND NOT EXISTS (SELECT 1 FROM accounts.sessions WHERE user_id=$3 AND surface='console' AND level<>'pending_mfa' AND ip <<= $5::cidr)
 ON CONFLICT(user_id,kind,source) DO NOTHING`, uuid.UUID(n.site.ID), n.account, n.user, session.String(), network.String())
	if err != nil {
		return fmt.Errorf("record a sign-in from a new location: %w", err)
	}
	return nil
}
