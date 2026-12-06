"""Nutrition values from the food composition table: of a recipe's portion, and the food of a product."""

from fastapi import APIRouter, Depends, Query

from app.api.dependencies.group import require_member
from app.schemas.nutrition import FoodRead, ProductNutrition, ProductNutritionWrite, RecipeNutrition
from app.services import catalog_service, nutrition_service, recipe_service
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
