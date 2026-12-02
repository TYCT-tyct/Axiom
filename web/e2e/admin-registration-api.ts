import type { Schemas } from "./admin-data.ts";
import { base, changes, ofSite, reads, route } from "./admin-route.ts";

const registration: Schemas["RegistrationPolicy"] = {
  mode: "invite",
  human_check: true,
  human_check_bits: 18,
  domain_burst: 20,
  domain_per_hour: 200,
  domain_allow: [],
  domain_deny: ["mailinator.com"],
};

// The registration page's rules and its list of registration codes.
export const registrationHandlers = [
  route("get", `${base}/sites/{site_id}/registration`, reads("sites.manage"), ({ params, state }) =>
    ofSite(state, params.site_id, { policy: state.registration ?? registration, defaults: registration }),
  ),
  route("put", `${base}/sites/{site_id}/registration`, changes("sites.manage"), ({ body, params, state }) => {
    if (params.site_id === state.siteId) state.registration = body.policy;
    return ofSite(state, params.site_id, { policy: body.policy, defaults: registration });
  }),
  route("get", `${base}/sites/{site_id}/registration/codes`, reads("sites.manage"), ({ params, state }) =>
    ofSite(state, params.site_id, {
      data: [
        {
          id: "rgc_01jd8m3e5ytq4k9v2w7n6p0r8a",
          prefix: "k7qa",
          note: "launch partners",
          uses: 3,
          max_uses: 50,
          created_at: "2026-10-29T08:00:00.000Z",
          revoked: false,
        },
      ],
    }),
  ),
];
