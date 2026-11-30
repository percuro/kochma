export interface GroupBrief {
  id: number;
  name: string;
  role: 'admin' | 'member';
}

export interface Me {
  id: number;
  username: string;
  display_name: string;
  locale: 'de' | 'en' | null;
  role: 'admin' | 'user';
  /** Confirmed address, and one waiting for confirmation */
  email: string | null;
  email_pending: string | null;
  groups: GroupBrief[];
  today: string;
  timezone: string;
  /** false: logs in through the OIDC provider only */
  has_password: boolean;
  oidc?: OidcLink | null;
}

/** The account's link to the OIDC provider, as the provider last described it */
export interface OidcLink {
  email: string | null;
  preferred_username: string | null;
  linked_at: string;
}

export interface Member {
  user_id: number;
  username: string;
  display_name: string;
  role: 'admin' | 'member';
  active: boolean;
  /** The account was deleted; what it entered stays under an anonymous name */
  deleted: boolean;
}

export interface Group {
  id: number;
  name: string;
  timezone: string | null;
  effective_timezone: string;
  /** Language of the units and aisles the household started with */
  language: 'de' | 'en';
  today: string;
  my_role: 'admin' | 'member';
  members: Member[];
}

export interface AuditEntry {
  id: number;
  user_id: number;
  entity: string;
  entity_id: number;
  action: string;
  diff: Record<string, unknown> | null;
  created_at: string;
}

export interface Meta {
  version: string;
  registration: 'invite' | 'open';
  setup_needed: boolean;
  links: { imprint_url: string | null; privacy_url: string | null; terms_url: string | null };
  limits: {
    groups_per_user: number | null;
    members_per_group: number | null;
  };
  /** E-mail is set up: forgotten password, addresses, links by mail */
  mail: boolean;
  /** Web Push: the key for subscribing; null = push notifications are off on this instance */
  vapid_public_key: string | null;
  /** Accounts unused for this many months are deleted after a warning; null = never */
  inactive_delete_months: number | null;
  /** Passwords can be used */
  password_login: boolean;
  /** Recipes can be read from a web address */
  url_import: boolean;
  /** Recipes can be read from photos and texts by a model (the operator brought a key) */
  ai_import: boolean;
  /** Login through an OIDC provider; null = not set up. label: name on the button */
  oidc: { label: string | null } | null;
}

export interface DeviceSession {
  id: number;
  created_at: string;
  last_seen_at: string | null;
  device: string | null;
  current: boolean;
  /** How the session was started */
  auth_method: 'password' | 'oidc';
}

export interface DeletionPreview {
  groups_deleted: { id: number; name: string }[];
  admin_handover: { group_id: number; group_name: string; new_admin_name: string }[];
  groups_kept: { id: number; name: string }[];
}

export interface AdminUser {
  id: number;
  username: string;
  display_name: string;
  email: string | null;
  role: 'admin' | 'user';
  is_active: boolean;
  created_at: string;
  last_seen_at: string | null;
  group_count: number;
  /** The day a warned, unused account will be deleted */
  deletion_due: string | null;
  /** false = logs in through the OIDC provider only */
  has_password: boolean;
  oidc_linked: boolean;
}

export interface InvitationCreated {
  id: number;
  purpose: 'signup' | 'password_reset';
  url: string;
  expires_at: string;
  email_sent: boolean;
}

export interface GroupInviteCreated {
  url: string;
  expires_at: string;
  email_sent: boolean;
}

export interface InvitationRead {
  id: number;
  purpose: 'signup' | 'password_reset';
  role: 'admin' | 'user' | null;
  note: string | null;
  email: string | null;
  target_username: string | null;
  created_by_username: string | null;
  created_at: string;
  expires_at: string;
}

/** Open registration with e-mail: the account follows once the link in the mail is used */
export interface RegistrationPending {
  email: string;
}

export type InvitationKind = 'group' | 'signup' | 'password_reset' | 'verify_email' | 'registration';

export interface InvitationInfo {
  kind: InvitationKind;
  group_name: string | null;
  username: string | null;
  /** verify_email, registration: the address being confirmed */
  email: string | null;
  expires_at: string;
}

/** Which reminders the account wants; empty until the first reminders exist */
export type NotifySettings = Record<string, never>;

export interface NotificationsState {
  settings: NotifySettings;
  /** This login receives push notifications */
  this_device: boolean;
  devices: number;
}

/** Security log: logins and changes to accounts */
export type SecurityDetails = Record<string, string | number | boolean | null>;

export interface SecurityEvent {
  id: number;
  created_at: string;
  event: string;
  actor_user_id: number | null;
  actor_username: string | null;
  target_user_id: number | null;
  target_username: string | null;
  /** Only for failed attempts and blocks, shortened: IPv4 /24, IPv6 /48 */
  ip_prefix: string | null;
  details: SecurityDetails;
}

export interface SecurityEventPage {
  events: SecurityEvent[];
  next_before_id: number | null;
  /** SECURITY_LOG_DAYS: how long entries are kept */
  retention_days: number;
}

/** An entry about the own account; an instance admin who acted stays unnamed */
export interface OwnSecurityEvent {
  id: number;
  created_at: string;
  event: string;
  actor: 'self' | 'admin' | null;
  ip_prefix: string | null;
  details: SecurityDetails;
}

export interface OwnSecurityEventPage {
  events: OwnSecurityEvent[];
  next_before_id: number | null;
}

// ---------- Kitchen: units, aisles, products, recipes, the shopping list ----------

/** An exact amount as the server sends it: "200", "3/2", "1/3" */
export type Amount = string;

export interface Unit {
  id: number;
  name: string;
  /** From two on ("2 Zehen"); null = like the name */
  plural: string | null;
  kind: 'mass' | 'volume' | 'count';
  factor: Amount | null;
}

export interface Aisle {
  id: number;
  name: string;
  position: number;
}

export interface Product {
  id: number;
  name: string;
  aisle_id: number | null;
  /** Recipes that use it */
  recipes: number;
}

export interface Ingredient {
  id: number;
  section: string | null;
  amount: Amount | null;
  unit: Unit | null;
  product: { id: number; name: string };
  note: string | null;
}

export interface Photo {
  id: number;
  file: string;
  width: number;
  height: number;
}

export interface RecipeSummary {
  id: number;
  title: string;
  servings: number;
  prep_minutes: number | null;
  cook_minutes: number | null;
  tags: string[];
  /** File of the cover photo */
  photo: string | null;
  products: string[];
  last_cooked_on: string | null;
  cooked_count: number;
  created_at: string;
}

export interface Recipe extends RecipeSummary {
  description: string | null;
  source_url: string | null;
  source_name: string | null;
  notes: string | null;
  ingredients: Ingredient[];
  steps: string[];
  photos: Photo[];
  version: number;
  created_by: number;
  updated_at: string;
}

export interface IngredientLine {
  text: string;
  section: string | null;
}

export interface RecipeWrite {
  title: string;
  description: string | null;
  servings: number;
  prep_minutes: number | null;
  cook_minutes: number | null;
  source_url: string | null;
  source_name: string | null;
  notes: string | null;
  tags: string[];
  ingredients: IngredientLine[];
  steps: string[];
  version?: number | null;
}

/** What a web page says about a recipe; fills the form */
export interface RecipeDraft {
  title: string;
  description: string | null;
  servings: number | null;
  prep_minutes: number | null;
  cook_minutes: number | null;
  source_url: string | null;
  source_name: string | null;
  tags: string[];
  ingredients: IngredientLine[];
  steps: string[];
  image_url: string | null;
  /** What a model could not read with certainty; shown above the form */
  warnings: string[];
}

/** How the server will understand a line */
export interface ParsedLine {
  text: string;
  amount: Amount | null;
  unit: string | null;
  product: string;
  known: boolean;
  note: string | null;
}

export interface ShoppingItem {
  id: number;
  product: { id: number; name: string };
  aisle_id: number | null;
  amount: Amount | null;
  unit: Unit | null;
  note: string | null;
  recipe: { id: number; title: string } | null;
  checked: boolean;
  version: number;
}

export interface ShoppingList {
  items: ShoppingItem[];
}
