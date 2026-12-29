import { createBrowserRouter, Navigate } from 'react-router-dom';
import { AppLayout } from '../components/AppLayout';
import { HouseholdFrame } from '../components/HouseholdFrame';
import { PantryOnly } from '../components/PantryOnly';
import { Loading, PageFailed } from '../components/Status';
import { StartPage } from '../pages/StartPage';
import { PlanPage } from '../pages/PlanPage';
import { RecipesPage } from '../pages/RecipesPage';
import { ShoppingPage } from '../pages/ShoppingPage';
import { lazyPage } from './lazy';
import { takeConnectRequest } from '../lib/connect';
import { takeEntryMarks } from '../lib/entry';

// The start and the four places of a household are what people open most, so they are in the
// main chunk. Every other page is its own chunk, loaded on first use; the service worker
// precaches all of them, so the app works offline as before.
const page = {
  invite: lazyPage(() => import('../pages/InvitePage'), (m) => m.InvitePage),
  shared: lazyPage(() => import('../pages/SharedRecipePage'), (m) => m.SharedRecipePage),
  register: lazyPage(() => import('../pages/RegisterPage'), (m) => m.RegisterPage),
  forgotPassword: lazyPage(() => import('../pages/ForgotPasswordPage'), (m) => m.ForgotPasswordPage),
  profile: lazyPage(() => import('../pages/ProfilePage'), (m) => m.ProfilePage),
  admin: lazyPage(() => import('../pages/AdminPage'), (m) => m.AdminPage),
  connect: lazyPage(() => import('../pages/ConnectPage'), (m) => m.ConnectPage),
  household: lazyPage(() => import('../pages/GroupPage'), (m) => m.GroupPage),
  kitchen: lazyPage(() => import('../pages/KitchenPage'), (m) => m.KitchenPage),
  eaters: lazyPage(() => import('../pages/EatersPage'), (m) => m.EatersPage),
  recipe: lazyPage(() => import('../pages/RecipePage'), (m) => m.RecipePage),
  recipeForm: lazyPage(() => import('../pages/RecipeFormPage'), (m) => m.RecipeFormPage),
  recipeImport: lazyPage(() => import('../pages/RecipeImportPage'), (m) => m.RecipeImportPage),
  cook: lazyPage(() => import('../pages/CookPage'), (m) => m.CookPage),
  aisles: lazyPage(() => import('../pages/AislesPage'), (m) => m.AislesPage),
  staples: lazyPage(() => import('../pages/StaplesPage'), (m) => m.StaplesPage),
  putAway: lazyPage(() => import('../pages/PutAwayPage'), (m) => m.PutAwayPage),
  pantry: lazyPage(() => import('../pages/PantryPage'), (m) => m.PantryPage),
  pantryProduct: lazyPage(() => import('../pages/PantryProductPage'), (m) => m.PantryProductPage),
  inventory: lazyPage(() => import('../pages/InventoryPage'), (m) => m.InventoryPage),
  places: lazyPage(() => import('../pages/PlacesPage'), (m) => m.PlacesPage),
  meals: lazyPage(() => import('../pages/MealSlotsPage'), (m) => m.MealSlotsPage),
  planShopping: lazyPage(() => import('../pages/PlanShoppingPage'), (m) => m.PlanShoppingPage),
  share: lazyPage(() => import('../pages/SharePage'), (m) => m.SharePage),
  more: lazyPage(() => import('../pages/MorePage'), (m) => m.MorePage),
  assistants: lazyPage(() => import('../pages/AssistantsPage'), (m) => m.AssistantsPage),
};

// Pages without the app's frame: one-time links (token in the fragment), registration, and a recipe shared by link
const standalone = { HydrateFallback: Loading, errorElement: <PageFailed /> };

// Before the router reads the address: the marks of the app that opened this one (lib/entry.ts)
takeEntryMarks();
// …and what the overview asks for when it wants to be connected (lib/connect.ts)
takeConnectRequest();

export const router = createBrowserRouter([
  { path: '/invite', lazy: page.invite, ...standalone },
  { path: '/s/:token', lazy: page.shared, ...standalone },
  { path: '/register', lazy: page.register, ...standalone },
  { path: '/forgot-password', lazy: page.forgotPassword, ...standalone },
  {
    path: '/',
    element: <AppLayout />,
    HydrateFallback: Loading,
    children: [
      {
        // A page that fails to load shows inside the frame, with the navigation still there
        errorElement: <PageFailed />,
        children: [
          { index: true, element: <StartPage /> },
          { path: 'profile', lazy: page.profile },
          { path: 'admin', lazy: page.admin },
          { path: 'connect', lazy: page.connect },
          { path: 'share', lazy: page.share },
          {
            path: 'g/:groupId',
            element: <HouseholdFrame />,
            children: [
              // A household opens with its week
              { index: true, element: <Navigate to="plan" replace /> },
              { path: 'plan', element: <PlanPage /> },
              { path: 'plan/meals', lazy: page.meals },
              { path: 'plan/shopping', lazy: page.planShopping },
              { path: 'recipes', element: <RecipesPage /> },
              { path: 'recipes/new', lazy: page.recipeForm },
              { path: 'recipes/import', lazy: page.recipeImport },
              // Until 0.8 the recipe catalogue lived here; what is left of it are the links to other sites
              { path: 'recipes/discover/*', element: <Navigate to="../recipes?tab=web" replace /> },
              { path: 'recipes/:recipeId', lazy: page.recipe },
              { path: 'recipes/:recipeId/edit', lazy: page.recipeForm },
              { path: 'recipes/:recipeId/cook', lazy: page.cook },
              { path: 'shopping', element: <ShoppingPage /> },
              { path: 'shopping/aisles', lazy: page.aisles },
              { path: 'shopping/staples', lazy: page.staples },
              {
                element: <PantryOnly />,
                children: [
                  { path: 'shopping/put-away', lazy: page.putAway },
                  { path: 'pantry', lazy: page.pantry },
                  { path: 'pantry/inventory', lazy: page.inventory },
                  { path: 'pantry/places', lazy: page.places },
                ],
              },
              // Also without a pantry: a product's picture, price, units and barcodes
              { path: 'pantry/:productId', lazy: page.pantryProduct },
              { path: 'more', lazy: page.more },
              { path: 'household', lazy: page.household },
              { path: 'household/kitchen', lazy: page.kitchen },
              { path: 'household/eaters', lazy: page.eaters },
              { path: 'household/assistants', lazy: page.assistants },
            ],
          },
          { path: '*', element: <Navigate to="/" replace /> },
        ],
      },
    ],
  },
]);
