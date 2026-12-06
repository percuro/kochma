"""What a recipe's portion holds and costs: nutrition values from the food composition table, and prices."""

from fastapi import APIRouter, Depends, Query

from app.api.dependencies.group import require_member
from app.schemas.cost import RecipeCost
from app.schemas.nutrition import FoodRead, ProductNutrition, ProductNutritionWrite, RecipeNutrition
from app.services import catalog_service, cost_service, nutrition_service, recipe_service
from app.services.access import GroupContext

router = APIRouter()


@router.get("/nutrition/foods", response_model=list[FoodRead])
def search_foods(q: str = Query(min_length=2, max_length=60), ctx: GroupContext = Depends(require_member)):
    """Foods of the table whose name holds every word of ``q``, to choose one for a product."""
    return nutrition_service.search(ctx, q)


@router.put("/products/{product_id}/nutrition", response_model=ProductNutrition)
def choose_food(product_id: int, data: ProductNutritionWrite, ctx: GroupContext = Depends(require_member)):
    product = catalog_service.get_product(ctx, product_id)
    chosen = nutrition_service.choose(ctx, product, data.choice, data.code)
    ctx.db.commit()
    return chosen


@router.get("/recipes/{recipe_id}/nutrition", response_model=RecipeNutrition)
def recipe_nutrition(recipe_id: int, ctx: GroupContext = Depends(require_member)):
    """What a portion holds, estimated from the ingredients; what could not be counted is named."""
    return nutrition_service.of_recipe(ctx, recipe_service.get_recipe(ctx, recipe_id))


@router.get("/recipes/{recipe_id}/cost", response_model=RecipeCost)
def recipe_cost(recipe_id: int, ctx: GroupContext = Depends(require_member)):
    """What the recipe and a portion of it cost, by the last price of each product; what has no price is named."""
    return cost_service.of_recipe(ctx, recipe_service.get_recipe(ctx, recipe_id))
