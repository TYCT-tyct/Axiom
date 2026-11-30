"""Print the current six-digit TOTP code (RFC 6238, SHA-1, 30 s) of a base32 secret, as an authenticator app would."""

import base64
import hmac
import struct
import sys
import time

secret = base64.b32decode(sys.argv[1] + "=" * (-len(sys.argv[1]) % 8))
mac = hmac.new(secret, struct.pack(">Q", int(time.time()) // 30), "sha1").digest()
at = mac[-1] & 15
print("%06d" % ((struct.unpack(">I", mac[at:at + 4])[0] & 0x7fffffff) % 1000000))
