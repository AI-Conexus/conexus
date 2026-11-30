/** What the administration record says happened, the one owner of the list (C26). */
export const ADMIN_ENTRY_KINDS = [
  'MEMBER_ROLE_CHANGED',
  'MEMBER_REMOVED',
  'MEMBER_LEFT',
  'INVITATION_CREATED',
  'INVITATION_CANCELED',
  'INVITATION_RENEWED',
  'INVITATION_ACCEPTED',
  'APP_ACCESS_CHANGED',
  'APP_ACCESS_REVOKED',
  'CONNECTION_LINKED',
  'CONNECTION_REMOVED',
  'PROJECT_CONNECTION_GRANTED',
  'PROJECT_CONNECTION_REVOKED',
  'PUBLISH_REQUEST_DECIDED',
  'APP_VERSION_PUBLISHED',
  'TEAM_CREATED',
  'TEAM_RENAMED',
  'TEAM_REMOVED',
  'TEAM_MEMBER_ADDED',
  'TEAM_MEMBER_REMOVED',
  'DATA_GRANT_SET',
  'APP_REASSIGNED',
  'APP_PUBLISHER_LEFT',
] as const

/** How the one who acted entered: a member, the installation's operator, or the person on themself. */
export const ADMIN_ACTOR_KINDS = ['MEMBER', 'OPERATOR', 'SELF'] as const
