import { Link } from 'react-router-dom';
import { useFormat } from '../hooks/useFormat';
import { useGroupQuery } from '../hooks/useGroupData';
import { useT } from '../i18n';
import { intlLocale } from '../lib/format';
import type { Nutrients, NutritionLine, RecipeNutrition } from '../lib/types';

/** The order of a food label */
const ROWS: (keyof Nutrients)[] = ['kcal', 'fat', 'saturated', 'carbs', 'sugar', 'fibre', 'protein', 'salt'];
const LEFT_OUT: NutritionLine['state'][] = ['no_food', 'no_amount', 'no_weight'];

/**
 * What a portion holds, estimated from the ingredients: one calm line, the label's eight values behind
 * it, and what could not be counted by name, with where to say it.
 */
export function Nutrition({ recipeId }: { recipeId: number }) {
  const n = useT().nutrition;
  const locale = intlLocale(useFormat().lang);
  const query = useGroupQuery<RecipeNutrition>(`/recipes/${recipeId}/nutrition`);
  const data = query.data;
  // The place is kept while the values load: what stands below does not jump under a finger
  if (!data) return <div className="nutrition-slot" />;
  if (data.of === 0) return null;
  const whole = new Intl.NumberFormat(locale, { maximumFractionDigits: 0 });
  const tenth = new Intl.NumberFormat(locale, { maximumFractionDigits: 1 });
  const portion = data.per_serving;
  const left = data.lines.filter((line) => LEFT_OUT.includes(line.state));
  const toTaste = data.lines.filter((line) => line.state === 'to_taste').map((line) => line.product);
  const partly = data.counted < data.of ? n.partly(data.counted, data.of) : null;
  return (
    <div className="nutrition-slot">
      <details className="nutrition">
        <summary>
          {portion ? (
            <span>
              <b>{n.perServing}</b>{' '}
              {n.summary(whole.format(portion.kcal), whole.format(portion.protein), whole.format(portion.fat), whole.format(portion.carbs))}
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
        <p className="subtle small">{data.estimated ? `${n.estimated} ` : ''}{n.source}</p>
      </details>
    </div>
  );
}
