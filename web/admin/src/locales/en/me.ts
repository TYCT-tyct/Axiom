export default {
  account: { title: "Account", noRole: "No platform role", and: ", " },
  session: {
    title: "This sign-in",
    detail: "If nothing is done, you are signed out at {{at}}.",
    since: "Signed in at {{at}}. Signed out after {{minutes}} minutes without activity, and at {{until}} at the latest",
    signOut: "Sign out",
  },
  twoStep: {
    title: "Two-step verification",
    lede: "The admin asks for it every time you sign in, and it cannot be turned off",
    verifier: "Authenticator",
    verifierDetail: "The 6-digit code it makes is asked for when you sign in.",
    bound: "Set up",
    unbound: "Not set up",
    replace: "Use another authenticator",
    codes: "Recovery codes",
    codesDetail:
      "For when your phone is not with you. Each works once; generating new ones makes the current ones stop working at once.",
    codesUse: "For when your phone is not with you. Each works once; ",
    codesLeft_one: "{{count}} left",
    codesLeft_other: "{{count}} left",
    codesFew_one: "only {{count}} left",
    codesFew_other: "only {{count}} left",
    regenerate: "Generate new ones",
  },
};
