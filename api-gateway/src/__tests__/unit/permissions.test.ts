/**
 * Unit Tests — permission & role utility logic
 * Tests the pure helper functions extracted from auth middleware.
 */

// ─── hasPermission helper ─────────────────────────────────────────────────────
function hasPermission(userPerms: string[], required: string): boolean {
  return userPerms.includes(required);
}

function hasAnyPermission(userPerms: string[], required: string[]): boolean {
  return required.some((p) => userPerms.includes(p));
}

function hasRole(userRoles: string[], required: string): boolean {
  return userRoles.includes(required);
}

// ─── Tests ────────────────────────────────────────────────────────────────────
describe("hasPermission", () => {
  it("returns true when user has the required permission", () => {
    expect(hasPermission(["create_job", "view_candidates"], "create_job")).toBe(true);
  });

  it("returns false when user lacks the permission", () => {
    expect(hasPermission(["view_candidates"], "delete_job")).toBe(false);
  });

  it("returns false for empty permission list", () => {
    expect(hasPermission([], "create_job")).toBe(false);
  });
});

describe("hasAnyPermission", () => {
  it("returns true when user has at least one of the required permissions", () => {
    expect(hasAnyPermission(["view_reports", "view_candidates"], ["export_reports", "view_reports"])).toBe(true);
  });

  it("returns false when user has none of the required permissions", () => {
    expect(hasAnyPermission(["create_job"], ["view_reports", "export_reports"])).toBe(false);
  });

  it("returns false for empty user permissions", () => {
    expect(hasAnyPermission([], ["view_reports"])).toBe(false);
  });

  it("returns false for empty required list", () => {
    expect(hasAnyPermission(["create_job"], [])).toBe(false);
  });
});

describe("hasRole", () => {
  it("returns true when user has the role", () => {
    expect(hasRole(["recruiter", "hr"], "recruiter")).toBe(true);
  });

  it("returns false when user does not have the role", () => {
    expect(hasRole(["recruiter"], "admin")).toBe(false);
  });

  it("admin role does not implicitly include other roles", () => {
    expect(hasRole(["admin"], "recruiter")).toBe(false);
  });
});

// ─── Role-based permission matrix ─────────────────────────────────────────────
describe("role permission matrix — business rules", () => {
  const ROLE_PERMISSIONS: Record<string, string[]> = {
    admin:     ["manage_users", "manage_companies", "view_reports", "export_reports", "invite_user"],
    recruiter: ["create_job", "view_candidates", "manage_pipeline", "invite_user"],
    hr:        ["view_candidates", "manage_pipeline", "view_reports"],
    manager:   ["view_candidates", "view_reports", "approve_offer"],
  };

  it("admin can export reports", () => {
    expect(hasPermission(ROLE_PERMISSIONS.admin, "export_reports")).toBe(true);
  });

  it("recruiter cannot export reports", () => {
    expect(hasPermission(ROLE_PERMISSIONS.recruiter, "export_reports")).toBe(false);
  });

  it("hr can manage pipeline", () => {
    expect(hasPermission(ROLE_PERMISSIONS.hr, "manage_pipeline")).toBe(true);
  });

  it("manager cannot create jobs", () => {
    expect(hasPermission(ROLE_PERMISSIONS.manager, "create_job")).toBe(false);
  });

  it("any recruiter/hr/manager can view candidates", () => {
    const roles = ["recruiter", "hr", "manager"];
    for (const role of roles) {
      expect(hasPermission(ROLE_PERMISSIONS[role], "view_candidates")).toBe(true);
    }
  });
});

// ─── OTP edge cases ────────────────────────────────────────────────────────────
describe("OTP validation logic", () => {
  function isValidOtp(otp: string): boolean {
    return /^\d{6}$/.test(otp);
  }

  it("accepts a valid 6-digit OTP", () => {
    expect(isValidOtp("123456")).toBe(true);
  });

  it("rejects OTPs shorter than 6 digits", () => {
    expect(isValidOtp("12345")).toBe(false);
  });

  it("rejects OTPs longer than 6 digits", () => {
    expect(isValidOtp("1234567")).toBe(false);
  });

  it("rejects non-numeric OTPs", () => {
    expect(isValidOtp("abc123")).toBe(false);
    expect(isValidOtp("12 345")).toBe(false);
  });

  it("rejects empty string", () => {
    expect(isValidOtp("")).toBe(false);
  });
});

// ─── JWT payload validation ────────────────────────────────────────────────────
describe("JWT payload shape validation", () => {
  interface JwtPayload {
    userId?: string;
    email?: string;
    roles?: string[];
    companyId?: string | null;
    permissions?: string[];
  }

  function isValidPayload(p: JwtPayload): boolean {
    return (
      typeof p.userId === "string" &&
      typeof p.email === "string" &&
      Array.isArray(p.roles) &&
      p.roles.length > 0
    );
  }

  it("accepts a complete valid payload", () => {
    expect(isValidPayload({ userId: "abc", email: "a@b.com", roles: ["recruiter"] })).toBe(true);
  });

  it("rejects payload missing userId", () => {
    expect(isValidPayload({ email: "a@b.com", roles: ["recruiter"] })).toBe(false);
  });

  it("rejects payload with empty roles array", () => {
    expect(isValidPayload({ userId: "x", email: "a@b.com", roles: [] })).toBe(false);
  });

  it("rejects payload missing email", () => {
    expect(isValidPayload({ userId: "x", roles: ["admin"] })).toBe(false);
  });
});
