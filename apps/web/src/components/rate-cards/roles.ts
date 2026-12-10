/** Role keys are the keys of ROLE_PERMISSIONS in apps/api/src/constants/rbac.ts. */
export const RATE_ROLES: { value: string; label: string }[] = [
  { value: "workspace-manager", label: "Workspace manager" },
  { value: "department-head", label: "Department head" },
  { value: "project-manager", label: "Project manager" },
  { value: "team-lead", label: "Team lead" },
  { value: "member", label: "Member" },
  { value: "contractor", label: "Contractor" },
  { value: "workspace-viewer", label: "Workspace viewer" },
  { value: "project-viewer", label: "Project viewer" },
  { value: "stakeholder", label: "Stakeholder" },
  { value: "client", label: "Client" },
  { value: "guest", label: "Guest" },
];

export function roleLabel(role: string): string {
  return RATE_ROLES.find((r) => r.value === role)?.label ?? role;
}
