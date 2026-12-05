const DEFAULT_POST_LOGIN_DESTINATION = "/dashboard";
const ambiguousPathEncoding = /%(?:2e|2f|23|25|3f|5c)/i;

export function getPostLoginDestination(
  redirectTo: string | null,
  applicationOrigin: string,
  inheritedFragment = "",
): string {
  if (!redirectTo || redirectTo.trim() !== redirectTo) {
    return DEFAULT_POST_LOGIN_DESTINATION;
  }

  try {
    const destination = new URL(redirectTo, applicationOrigin);

    if (
      destination.origin !== applicationOrigin ||
      destination.username ||
      destination.password ||
      ambiguousPathEncoding.test(destination.pathname)
    ) {
      return DEFAULT_POST_LOGIN_DESTINATION;
    }

    if (!destination.hash && inheritedFragment) {
      destination.hash = inheritedFragment;
    }

    return destination.href;
  } catch {
    return DEFAULT_POST_LOGIN_DESTINATION;
  }
}
