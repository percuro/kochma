export interface GroupBrief {
  id: number;
  name: string;
  role: 'admin' | 'member';
  /** Whether it keeps a pantry: the navigation knows it before the household is loaded */
  uses_pantry?: boolean;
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
  /** What the household pays in (ISO 4217); prices are whole hundredths of it */
  currency: string;
  /** What a week of the plan may cost; null: no budget */
  weekly_budget_cents: number | null;
  /** What the household uses beyond plan, recipes and shopping list; what is off is hidden, not deleted */
  uses_pantry?: boolean;
  uses_costs?: boolean;
  uses_nutrition?: boolean;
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
  /** Links to recipes on other sites (the operator named some in WEB_SOURCES) */
  web_sources?: boolean;
  /** A recipe can be shared by a link that opens without an account (RECIPE_SHARING) */
  recipe_sharing?: boolean;
  /** Login through an OIDC provider; null = not set up. label: name on the button */
  oidc: { label: string | null } | null;
  /** A public demo that resets itself every hour (DEMO_MODE): its shared account; null = a normal instance */
  demo?: { username: string; password: string } | null;
  /** The household's overview (VORZIMMA_URL); opened from there, the top bar links back */
  vorzimma_url?: string | null;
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
/** Which reminders an account wants; the hours are in each household's time zone. */
export interface NotifySettings {
  expiring: boolean;
  morning_hour: number;
  prep: boolean;
  missing: boolean;
  evening_hour: number;
}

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

/** A unit in the household's list of units */
export interface UnitListed extends Unit {
  /** Made from the built-in catalogue: lines find it by all its usual spellings */
  catalog: boolean;
  /** Recipes that use it, and everything that does */
  recipes: number;
  uses: number;
}

export interface Aisle {
  id: number;
  name: string;
  position: number;
}

/** A product as a line names it. */
export interface ProductRef {
  id: number;
  name: string;
  /** Both forms once the household wrote both ("Apfel", "Äpfel"); else null */
  singular?: string | null;
  plural?: string | null;
}

export interface Product {
  id: number;
  name: string;
  singular?: string | null;
  plural?: string | null;
  /** Another product that is this one in the other number ("Äpfel" next to "Apfel") */
  same_as?: number | null;
  aisle_id: number | null;
  /** Recipes that use it */
  recipes: number;
  /** How often it was ticked off on the shopping list (from 1.9.0) */
  times_bought?: number;
  /** Whether the pantry keeps count of it: null = not asked yet, false = never */
  tracked: boolean | null;
  /** Only there or used up, no amounts */
  presence_only: boolean;
  /** null = counted in pieces */
  stock_unit: Unit | null;
  min_amount: Amount | null;
  location_id: number | null;
  shelf_days: number | null;
  /** Food groups for dislikes and allergies; set: said by the household, else from the name */
  food_groups: string[];
  food_groups_set: boolean;
  /** Its food in the food composition table; set: chosen by the household, else from the name */
  nutrition?: ProductNutrition | null;
  picture?: Picture | null;
}

export interface ProductNutrition {
  code: string | null;
  name: string | null;
  /** Per 100 g */
  kcal: number | null;
  /** Counts as nothing (water, a spice) */
  nothing: boolean;
  set: boolean;
}

/** Energy in kcal, the rest in grams */
export interface Nutrients {
  kcal: number;
  protein: number;
  fat: number;
  saturated: number;
  carbs: number;
  sugar: number;
  fibre: number;
  salt: number;
}

/** A food of the table, per 100 g */
export interface FoodHit extends Nutrients {
  code: string;
  name: string;
}

export interface NutritionLine {
  ingredient_id: number;
  product_id: number;
  product: string;
  state: 'counted' | 'nothing' | 'to_taste' | 'no_food' | 'no_amount' | 'no_weight';
  food: string | null;
  grams: number | null;
  kcal: number | null;
  estimated: boolean;
}

/** What a portion of a recipe holds, estimated from its ingredients */
export interface RecipeNutrition {
  servings: number;
  per_serving: Nutrients | null;
  counted: number;
  of: number;
  estimated: boolean;
  lines: NutritionLine[];
}

export interface FoodGroup {
  key: string;
  name: string;
  /** One of the 14 allergens declared in the EU */
  allergen: boolean;
  /** Avoiding it avoids these too ("meat": pork, beef …) */
  parts: string[];
}

export type DislikeLevel = 'dislike' | 'allergy';

export interface Dislike {
  product_id: number | null;
  food_group: string | null;
  name: string;
  level: DislikeLevel;
}

/** Someone the household cooks for: a member, or a person without a login */
export interface Eater {
  id: number;
  name: string;
  member: boolean;
  me: boolean;
  dislikes: Dislike[];
}

/** Why a product of a recipe is avoided: the avoided food groups it counts as, the avoided products it is */
export interface TasteDetail {
  product_id: number;
  name: string;
  groups: string[];
  products: string[];
}

/** Someone a recipe does not suit, and what in it */
export interface TasteConflict {
  eater_id: number;
  name: string;
  level: DislikeLevel;
  items: string[];
  /** The same products with the reason (left out in lists of recipes and by older servers) */
  details?: TasteDetail[];
}

export interface Ingredient {
  id: number;
  section: string | null;
  amount: Amount | null;
  unit: Unit | null;
  product: ProductRef;
  note: string | null;
  /** What the pantry has of the product; null when it does not keep count of it */
  stock?: IngredientStock | null;
}

export interface IngredientStock {
  present: boolean;
  /** In the ingredient's unit; null when the two cannot be compared */
  available: Amount | null;
  /** Only there or used up, no amounts */
  presence_only: boolean;
}

export interface Photo {
  id: number;
  file: string;
  width: number;
  height: number;
  /** Whose picture it is, when it is not the household's own (a catalogue picture) */
  credit?: string | null;
  license?: string | null;
  source_url?: string | null;
}

export interface RecipeSummary {
  id: number;
  title: string;
  servings: number;
  prep_minutes: number | null;
  cook_minutes: number | null;
  tags: string[];
  /** The meals it suits; empty: not said */
  meals?: MealKind[];
  /** File of the cover photo */
  photo: string | null;
  products: string[];
  last_cooked_on: string | null;
  cooked_count: number;
  created_at: string;
  /** The household's mean (one decimal), how many rated, and the own stars */
  rating: number | null;
  rating_count: number;
  my_rating: number | null;
  /** Whom it does not suit, allergies first (left out where the server does not say) */
  tastes?: TasteConflict[];
}

export interface ApiKey {
  id: number;
  label: string;
  group_id: number;
  group_name: string;
  scopes: ('read' | 'shopping' | 'kitchen' | 'invite' | 'calendar')[];
  created_at: string;
  last_used_at: string | null;
  expires_at: string | null;
  revoked_at: string | null;
}

export interface ApiKeyCreated extends ApiKey {
  /** Shown once */
  token: string;
}

export interface Rating {
  user_id: number;
  name: string;
  stars: number;
}

export interface CookNote {
  /** The entry of the cooking log */
  id: number;
  cooked_on: string;
  note: string;
  /** Who cooked */
  name: string;
}

/** The link under which a recipe can be read without an account. */
export interface RecipeShare {
  url: string;
  created_at: string;
}

/** A recipe as its link shows it (/s/<token>): what one passes on, nothing of the household. */
export interface SharedRecipe {
  title: string;
  description: string | null;
  servings: number;
  prep_minutes: number | null;
  cook_minutes: number | null;
  tags: string[];
  ingredients: Omit<Ingredient, 'stock'>[];
  steps: string[];
  photos: Photo[];
  source_url: string | null;
  source_name: string | null;
  source_license?: string | null;
  source_license_url?: string | null;
  source_credit?: string | null;
  source_note?: string | null;
}

export interface Recipe extends RecipeSummary {
  description: string | null;
  source_url: string | null;
  source_name: string | null;
  /** What the licence of a recipe saved from Wikibooks (the catalogue of 0.8) asks to keep: licence, whom to name, what was changed */
  source_license?: string | null;
  source_license_url?: string | null;
  source_credit?: string | null;
  source_note?: string | null;
  catalog_id?: string | null;
  notes: string | null;
  /** What the cooks noted after cooking it, the latest first */
  cook_notes?: CookNote[];
  prep_ahead: string | null;
  ingredients: Ingredient[];
  steps: string[];
  photos: Photo[];
  version: number;
  created_by: number;
  updated_at: string;
  /** Every rating, the highest first */
  ratings: Rating[];
  /** Its link for people without an account, once someone shared it */
  share?: RecipeShare | null;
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
  prep_ahead?: string | null;
  meals?: MealKind[];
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
  /** Left out by the server; an export of another app may bring them */
  notes?: string | null;
  prep_ahead?: string | null;
  meals?: MealKind[];
}

/** A recipe on another site: only its title and address; the recipe is fetched on taking it over */
export interface WebLink {
  id: number;
  source: string;
  site: string;
  url: string;
  title: string;
  date: string;
  saved_recipe_id: number | null;
}

export interface WebLinkPage {
  links: WebLink[];
  more: boolean;
}

export interface WebSource {
  key: string;
  name: string;
  home: string;
  language: string | null;
  hidden: boolean;
  links: number;
  fetched_at: string | null;
  ok: boolean | null;
  error: string | null;
}

export interface WebRefreshOutcome {
  source: string;
  ok: boolean;
  count: number;
  error: string | null;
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
  product: ProductRef;
  aisle_id: number | null;
  amount: Amount | null;
  unit: Unit | null;
  note: string | null;
  recipe: { id: number; title: string } | null;
  checked: boolean;
  version: number;
  /** Put into the pantry already (or skipped there) */
  stocked: boolean;
  /** Whether the pantry keeps count of the product: null = not asked yet, false = never */
  tracked: boolean | null;
  picture?: Picture | null;
}

export interface ShoppingList {
  items: ShoppingItem[];
}

/** A shop: every aisle of the household in the order of its way, and whether it has it. */
export interface Store {
  id: number;
  name: string;
  aisles: { aisle_id: number; hidden: boolean }[];
}

/** Something bought regularly: it goes on the list by itself on ``next_on``. */
export interface Staple {
  id: number;
  product: ProductRef;
  amount: Amount | null;
  unit: Unit | null;
  note: string | null;
  every_days: number;
  next_on: string;
  paused: boolean;
}

// ---------- Pantry ----------

export interface StorageLocation {
  id: number;
  name: string;
  position: number;
  /** A freezer: what goes in notes the day it was frozen */
  frozen: boolean;
}

export interface StockEntry {
  id: number;
  location_id: number | null;
  /** In the product's stock unit; null for a product that is only there or not */
  amount: Amount | null;
  best_before: string | null;
  opened_on: string | null;
  frozen_on: string | null;
  created_at: string;
}

export interface PantryProduct {
  product: { id: number; name: string };
  tracked: boolean | null;
  presence_only: boolean;
  /** Leftovers of a recipe, counted in portions */
  leftovers?: boolean;
  /** null = pieces */
  unit: Unit | null;
  /** null for a product that is only there or not */
  total: Amount | null;
  present: boolean;
  /** What the entries there now were bought with */
  bought: Amount | null;
  min_amount: Amount | null;
  low: boolean;
  location_id: number | null;
  shelf_days: number | null;
  units: { unit: Unit; amount: Amount }[];
  /** Sent back with a count */
  version: number;
  /** Opened first, then the earliest date */
  entries: StockEntry[];
  /** Shown while a booking of this product waits on the device */
  waiting?: boolean;
  /** The last price: `cents` for `amount` of the stock unit */
  price?: { cents: number; amount: Amount } | null;
  picture?: Picture | null;
}

/** A product's picture: the emoji (chosen, or the one of its name) and the file of an own photo */
export interface Picture {
  emoji: string | null;
  chosen: boolean;
  photo: string | null;
}

export interface Pantry {
  locations: StorageLocation[];
  products: PantryProduct[];
  /** Past its date or within three days */
  soon: { product_id: number; name: string; entry_id: number; best_before: string }[];
}

export interface Short {
  product_id: number;
  name: string;
  amount: Amount;
  unit: Unit | null;
}

export interface Booked {
  batch: number | null;
  short: Short[];
  replayed: boolean;
}

export interface JournalLine {
  id: number;
  batch: number;
  kind: 'purchase' | 'consume' | 'spoiled' | 'correct' | 'move' | 'open';
  product: { id: number; name: string };
  change: Amount | null;
  presence: number | null;
  /** A purchase put away with what was paid */
  price_cents?: number | null;
  recipe_id: number | null;
  user: string | null;
  created_at: string;
  undone: boolean;
}

export interface Journal {
  lines: JournalLine[];
  next: number | null;
}

// ---------- Meal plan ----------

/** What a meal of the day is, and what a recipe suits */
export type MealKind = 'breakfast' | 'main' | 'snack';

export interface MealSlot {
  id: number;
  name: string;
  position: number;
  /** null: something else */
  kind?: MealKind | null;
}

/** How far the pantry covers a recipe for the planned portions */
export interface Cover {
  missing: number;
  short: number;
  /** Ingredients the pantry cannot tell about */
  unknown: number;
  all_there: boolean;
  /** Products running out soon that the recipe uses */
  uses_soon: string[];
}

export type PlanKind = 'recipe' | 'leftovers' | 'note' | 'product';

export interface PlanEntry {
  id: number;
  /** "2026-11-24" */
  day: string;
  slot_id: number | null;
  position: number;
  kind: PlanKind;
  title: string | null;
  recipe: RecipeSummary | null;
  product_id: number | null;
  /** Something from the pantry: how much (null: some), of which unit (null: pieces), and whether it is there */
  amount?: Amount | null;
  unit?: Unit | null;
  stock_state?: 'enough' | 'short' | 'missing' | 'unknown' | null;
  servings: number | null;
  note: string | null;
  done: boolean;
  shopped: boolean;
  cover: Cover | null;
  leftovers: { available: Amount; best_before: string | null } | null;
  /** A recipe cooked ahead for later meals */
  prep?: PlanPrep | null;
  /** Leftovers of a recipe cooked ahead: the day it is cooked */
  prep_entry?: { id: number; day: string; slot_id: number | null; done: boolean } | null;
  version: number;
}

export interface PlanPrep {
  meals: { id: number; day: string; slot_id: number | null; servings: number | null; done: boolean }[];
  /** Portions frozen beyond the meals */
  freeze: number;
  /** When cooked: portions to keep, and how many of them into the freezer */
  leftovers: number;
  to_freezer: number;
}

export interface Expiring {
  product_id: number;
  name: string;
  entry_id: number;
  best_before: string;
  amount: Amount | null;
  unit: Unit | null;
  location_id: number | null;
  leftovers: boolean;
  planned: { entry_id: number; day: string; title: string | null }[];
}

export interface LeftoversInPantry {
  product_id: number;
  name: string;
  recipe_id: number | null;
  available: Amount;
  best_before: string | null;
}

export interface PlanWeek {
  /** The Monday */
  start: string;
  today: string;
  slots: MealSlot[];
  entries: PlanEntry[];
  expiring: Expiring[];
  leftovers: LeftoversInPantry[];
  /** What to do today for tomorrow's recipes */
  tomorrow: TomorrowNote[];
  /** What the week costs, by the last prices */
  cost?: WeekCost | null;
}

export interface WeekCost {
  currency: string;
  cents: number | null;
  /** Ingredients with a price, of all that have an amount */
  counted: number;
  of: number;
  budget_cents: number | null;
  /** Whether the household has said what anything costs */
  priced: boolean;
}

export interface CostLine {
  ingredient_id: number;
  product_id: number;
  product: string;
  cents: number | null;
  state: 'counted' | 'no_price' | 'no_unit' | 'to_taste' | 'little';
  estimated: boolean;
}

/** What a recipe and a portion of it cost, by the last price of each product */
export interface RecipeCost {
  currency: string;
  servings: number;
  cents: number | null;
  per_serving_cents: number | null;
  counted: number;
  of: number;
  estimated: boolean;
  lines: CostLine[];
}

/** What the open lines of the shopping list will cost; lines without a known cost are left out */
export interface ListCost {
  currency: string;
  items: { item_id: number; cents: number }[];
}

export interface TomorrowNote {
  entry_id: number;
  /** null: leftovers of a recipe that has been deleted */
  recipe_id: number | null;
  title: string;
  /** Only in the freezer: take out today */
  thaw: string[];
  prep_ahead: string | null;
  /** Missing and not on the shopping list */
  missing: string[];
  /** Cooked ahead for later meals: portions to cook */
  cook_ahead?: number | null;
}

export interface CookSuggestion {
  recipe: RecipeSummary;
  cover: Cover;
  /** Suits the meal it was asked for */
  fits?: boolean;
}

/** Why a recipe is proposed for a day. */
export interface ProposalReason {
  code: 'wished' | 'uses_soon' | 'all_there' | 'liked' | 'long_ago' | 'never' | 'quick' | 'suits_all' | 'repeated' | 'cheap';
  cents?: number | null;
  names?: string[] | null;
  days?: number | null;
  minutes?: number | null;
  rating?: number | null;
}

export interface Proposed {
  day: string;
  slot_id: number | null;
  recipe: RecipeSummary;
  servings: number;
  cover: Cover;
  reasons: ProposalReason[];
  kept?: boolean;
}

/** A week as the app would plan it; nothing of it is saved yet. */
export interface Proposal {
  start: string;
  end: string;
  items: Proposed[];
  /** Free meals no recipe was left for */
  open: { day: string; slot_id: number }[];
}

/** What a wish in words means for the household's recipes. */
export interface Wish {
  prefer: number[];
  avoid: number[];
  note: string | null;
}

export interface PlanNeed {
  product: { id: number; name: string };
  unit: Unit | null;
  needed: Amount | null;
  in_stock: Amount | null;
  stock_known: boolean;
  /** What the pantry has towards it: enough, short, missing, unknown; null: it keeps no count */
  stock_state?: string | null;
  on_list: Amount | null;
  listed: boolean;
  to_buy: Amount | null;
  covered: boolean;
  recipes: string[];
  entry_ids: number[];
}

export interface PlanShoppingPreview {
  start: string;
  end: string;
  entries: (PlanEntry & { included: boolean })[];
  lines: PlanNeed[];
}

/** A barcode the household knows: which product, what one pack holds (amount null: not known). */
export interface BarcodeCode {
  code: string;
  product: { id: number; name: string };
  amount: Amount | null;
  unit: Unit | null;
}

export interface BarcodeLookup {
  code: string;
  known: boolean;
  product: { id: number; name: string } | null;
  amount: Amount | null;
  unit: Unit | null;
  /** What Open Food Facts calls it; product: one of the household with that name */
  suggestion: { name: string; brand: string | null; pack: string | null; product: { id: number; name: string } | null } | null;
  /** Why there is no suggestion */
  lookup: 'off' | 'not_found' | 'failed' | 'limited' | 'found' | null;
}
