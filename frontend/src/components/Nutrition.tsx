import { Link } from 'react-router-dom';
import { useFormat } from '../hooks/useFormat';
import { useGroupQuery, useParts } from '../hooks/useGroupData';
import { useMoney } from '../hooks/useMoney';
import { useT } from '../i18n';
import { intlLocale } from '../lib/format';
import type { CostLine, Nutrients, NutritionLine, RecipeCost, RecipeNutrition } from '../lib/types';

/** The order of a food label */
const ROWS: (keyof Nutrients)[] = ['kcal', 'fat', 'saturated', 'carbs', 'sugar', 'fibre', 'protein', 'salt'];
const LEFT_OUT: NutritionLine['state'][] = ['no_food', 'no_amount', 'no_weight'];
const NO_COST: CostLine['state'][] = ['no_price', 'no_unit'];
/** For a household that does not want nutrition values */
const NOT_ASKED: Pick<RecipeNutrition, 'per_serving' | 'counted' | 'of' | 'estimated' | 'lines'> = { per_serving: null, counted: 0, of: 0, estimated: false, lines: [] };

/**
 * What a portion costs and holds, estimated from the ingredients: one calm line, behind it the
 * label's eight values and the cost of the whole recipe, and by name what could not be counted,
 * with where to say it. Costs are only mentioned once a product of the recipe has a price, and
 * each of the two only in a household that uses it.
 */
export function Nutrition({ recipeId }: { recipeId: number }) {
  const t = useT();
  const n = t.nutrition;
  const c = t.cost;
  const locale = intlLocale(useFormat().lang);
  const money = useMoney();
  const uses = useParts();
  const nutrition = useGroupQuery<RecipeNutrition>(`/recipes/${recipeId}/nutrition`, uses.nutrition);
  const price = useGroupQuery<RecipeCost>(`/recipes/${recipeId}/cost`, uses.costs);
  const data = uses.nutrition ? nutrition.data : NOT_ASKED;
  // The place is kept while the values load: what stands below does not jump under a finger
  if (!data || (uses.costs && !price.data && !price.isError)) return <div className="nutrition-slot" />;
  const cost = uses.costs && price.data?.per_serving_cents != null ? price.data : null;
  if (data.of === 0 && !cost) return null;
  const whole = new Intl.NumberFormat(locale, { maximumFractionDigits: 0 });
  const tenth = new Intl.NumberFormat(locale, { maximumFractionDigits: 1 });
  const portion = data.per_serving;
  const left = data.lines.filter((line) => LEFT_OUT.includes(line.state));
  const toTaste = data.lines.filter((line) => line.state === 'to_taste').map((line) => line.product);
  const unpriced = cost ? cost.lines.filter((line) => NO_COST.includes(line.state)) : [];
  const partly = portion && data.counted < data.of ? n.partly(data.counted, data.of) : null;
  const parts = [
    cost ? money.format(cost.per_serving_cents!) : null,
    portion ? n.summary(whole.format(portion.kcal), whole.format(portion.protein), whole.format(portion.fat), whole.format(portion.carbs)) : null,
  ].filter(Boolean);
  return (
    <div className="nutrition-slot">
      <details className="nutrition">
        <summary>
          {parts.length > 0 ? (
            <span>
              <b>{n.perServing}</b> {n.about} {parts.join(' · ')}
              {partly && <span className="subtle"> · {partly}</span>}
            </span>
          ) : <span className="subtle">{n.none(data.of)}</span>}
        </summary>
        {portion && (
          <table className="nutrition-table">
            <caption className="sr-only">{n.perServing}</caption>
            <tbody>
              {ROWS.map((key) => (
                <tr key={key} className={key === 'saturated' || key === 'sugar' ? 'of-which' : undefined}>
                  <th scope="row">{n.rows[key]}</th>
                  <td>{key === 'kcal' ? `${whole.format(portion.kcal)} kcal` : `${tenth.format(portion[key])} g`}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {left.length > 0 && (
          <>
            <p className="label">{n.left}</p>
            <ul className="list dense">
              {left.map((line) => (
                <li key={line.ingredient_id} className="row">
                  <span className="main">
                    <span className="title">{line.product}</span>
                    <span className="meta">{n.why[line.state as 'no_food' | 'no_amount' | 'no_weight']}</span>
                  </span>
                  {line.state === 'no_food' && <Link className="small" to="../../household/kitchen" relative="path">{n.assign}</Link>}
                  {line.state === 'no_weight' && <Link className="small" to={`../../pantry/${line.product_id}`} relative="path">{n.weigh}</Link>}
                </li>
              ))}
            </ul>
          </>
        )}
        {toTaste.length > 0 && <p className="subtle small">{n.toTaste(toTaste.join(', '))}</p>}
        {data.of > 0 && <p className="subtle small">{data.estimated ? `${n.estimated} ` : ''}{n.source}</p>}
        {cost && (
          <>
            <p className="label">{c.heading}</p>
            <p className="m-0">
              {c.whole(cost.servings, money.format(cost.cents!))}
              {cost.counted < cost.of && <span className="subtle"> · {c.partly(cost.counted, cost.of)}</span>}
            </p>
            {unpriced.length > 0 && (
              <ul className="list dense" aria-label={c.left}>
                {unpriced.map((line) => (
                  <li key={line.ingredient_id} className="row">
                    <span className="main">
                      <span className="title">{line.product}</span>
                      <span className="meta">{c.why[line.state as 'no_price' | 'no_unit']}</span>
                    </span>
                    <Link className="small" to={`../../pantry/${line.product_id}`} relative="path">{line.state === 'no_price' ? c.give : c.convert}</Link>
                  </li>
                ))}
              </ul>
            )}
            <p className="subtle small">{cost.estimated ? c.estimated : c.basis}</p>
          </>
        )}
      </details>
    </div>
  );
}
