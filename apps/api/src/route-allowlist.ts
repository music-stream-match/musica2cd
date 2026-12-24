export type AllowedRouteTier = "analyze" | "lookup" | "read" | "exempt";

export type AllowedRouteResult =
  | {
      allowed: true;
      tier: AllowedRouteTier;
      normalizedRoute: string;
      allow: string;
    }
  | {
      allowed: false;
      statusCode: 404;
      normalizedRoute: "unmatched";
      reason: "disallowed_path";
    }
  | {
      allowed: false;
      statusCode: 405;
      normalizedRoute: string;
      allow: string;
      reason: "disallowed_method";
    };

interface RouteRule {
  test: (pathname: string) => boolean;
  methods: readonly string[];
  tier: AllowedRouteTier;
  normalizedRoute: string;
  allow: string;
}

const DOCS_PATH_RE = /^\/v1\/docs(?:\/[a-zA-Z0-9._/-]*)?$/;
const JOB_PATH_RE = /^\/v1\/jobs\/[a-zA-Z0-9_-]{8,64}$/;
const REPORT_PATH_RE = /^\/v1\/reports\/[a-zA-Z0-9_-]{4,64}$/;
const ENCODED_TRAVERSAL_RE = /%2e|%2f|%5c/i;
const DOTFILE_SEGMENT_RE = /(?:^|\/)\./;

const ROUTE_RULES: readonly RouteRule[] = [
  {
    test: pathname => pathname === "/v1/health",
    methods: ["GET", "HEAD", "OPTIONS"],
    tier: "exempt",
    normalizedRoute: "/v1/health",
    allow: "GET, HEAD, OPTIONS",
  },
  {
    test: pathname => pathname === "/v1/openapi.json",
    methods: ["GET", "HEAD", "OPTIONS"],
    tier: "exempt",
    normalizedRoute: "/v1/openapi.json",
    allow: "GET, HEAD, OPTIONS",
  },
  {
    test: pathname => DOCS_PATH_RE.test(pathname),
    methods: ["GET", "HEAD", "OPTIONS"],
    tier: "exempt",
    normalizedRoute: "/v1/docs",
    allow: "GET, HEAD, OPTIONS",
  },
  {
    test: pathname => pathname === "/v1/analyze",
    methods: ["POST", "OPTIONS"],
    tier: "analyze",
    normalizedRoute: "/v1/analyze",
    allow: "POST, OPTIONS",
  },
  {
    test: pathname => JOB_PATH_RE.test(pathname),
    methods: ["GET", "HEAD", "OPTIONS"],
    tier: "read",
    normalizedRoute: "/v1/jobs/:id",
    allow: "GET, HEAD, OPTIONS",
  },
  {
    test: pathname => REPORT_PATH_RE.test(pathname),
    methods: ["GET", "HEAD", "OPTIONS"],
    tier: "read",
    normalizedRoute: "/v1/reports/:id",
    allow: "GET, HEAD, OPTIONS",
  },
  {
    test: pathname => pathname === "/v1/albums/lookup",
    methods: ["GET", "HEAD", "OPTIONS"],
    tier: "lookup",
    normalizedRoute: "/v1/albums/lookup",
    allow: "GET, HEAD, OPTIONS",
  },
];

const isUnsafePath = (pathname: string): boolean => {
  return (
    pathname.includes("..") ||
    pathname.includes("//") ||
    pathname.includes("\0") ||
    pathname.includes("\\") ||
    ENCODED_TRAVERSAL_RE.test(pathname) ||
    DOTFILE_SEGMENT_RE.test(pathname)
  );
};

export const matchAllowedApiRoute = (method: string, pathname: string): AllowedRouteResult => {
  if (!pathname.startsWith("/") || isUnsafePath(pathname)) {
    return {
      allowed: false,
      statusCode: 404,
      normalizedRoute: "unmatched",
      reason: "disallowed_path",
    };
  }

  const rule = ROUTE_RULES.find(candidate => candidate.test(pathname));
  if (!rule) {
    return {
      allowed: false,
      statusCode: 404,
      normalizedRoute: "unmatched",
      reason: "disallowed_path",
    };
  }

  const upperMethod = method.toUpperCase();
  if (!rule.methods.includes(upperMethod)) {
    return {
      allowed: false,
      statusCode: 405,
      normalizedRoute: rule.normalizedRoute,
      allow: rule.allow,
      reason: "disallowed_method",
    };
  }

  return {
    allowed: true,
    tier: rule.tier,
    normalizedRoute: rule.normalizedRoute,
    allow: rule.allow,
  };
};
