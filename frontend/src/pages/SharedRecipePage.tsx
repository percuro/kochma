import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { APP_NAME } from '../app/brand';
import { BrandMark } from '../components/BrandMark';
import { ClockIcon, MinusIcon, PlusIcon } from '../components/Icons';
import { LegalLinks } from '../components/LegalLinks';
import { PrintButton } from '../components/PrintButton';
import { PhotoCredit, SourceLine } from '../components/SourceLine';
import { Loading } from '../components/Status';
import { useFormat } from '../hooks/useFormat';
import { useT } from '../i18n';
import { ApiError, apiFetch, apiUrl, errorText } from '../lib/api';
import { intlLocale } from '../lib/format';
import { amountText, ingredientName, sections, totalMinutes } from '../lib/recipes';
import type { SharedRecipe } from '../lib/types';

/**
 * A recipe someone shared by a link (/s/<token>): read without an account. It shows the recipe and
 * nothing of the household it comes from; portions can be changed, and it prints like any recipe.
 */
export function SharedRecipePage() {
  const t = useT();
  const s = t.shared;
  const { token = '' } = useParams();
  const query = useQuery({
    queryKey: ['shared', token],
    queryFn: () => apiFetch<SharedRecipe>(`/v1/shared/${encodeURIComponent(token)}`),
    retry: false,
    staleTime: Infinity,
  });
  const gone = query.error instanceof ApiError && query.error.status === 404;
  return (
    <div className="shared-page">
      <header className="shared-head">
        <Link to="/" className="brand"><BrandMark />{APP_NAME}</Link>
      </header>
      <main id="content" className="content">
        {query.isPending ? <Loading /> : query.data ? <SharedView recipe={query.data} token={token} /> : (
          <>
            <h1>{s.goneTitle}</h1>
            <p role="alert">{gone ? s.gone : errorText(query.error)}</p>
          </>
        )}
      </main>
      <footer className="shared-foot">
        <p className="subtle small m-0">{s.madeWith(APP_NAME)}</p>
        <LegalLinks />
      </footer>
    </div>
  );
}

function SharedView({ recipe, token }: { recipe: SharedRecipe; token: string }) {
  const t = useT();
  const r = t.recipes;
  const format = useFormat();
  const locale = intlLocale(format.lang);
  const [servings, setServings] = useState(recipe.servings);
  // The window is named after the recipe, as the server names the page it sends
  useEffect(() => {
    document.title = `${recipe.title} · ${APP_NAME}`;
  }, [recipe.title]);
  const minutes = totalMinutes(recipe);
  const facts = [minutes !== null && r.minutes(minutes), ...recipe.tags].filter(Boolean);
  const photo = (file: string) => apiUrl(`/v1/shared/${encodeURIComponent(token)}/photos/${file}`);
  const credited = recipe.photos.filter((item) => item.credit || item.license);
  return (
    <article>
      {recipe.photos.length > 0 && (
        <div className="photos">
          {recipe.photos.map((item, index) => (
            <img key={item.id} src={photo(item.file)} width={item.width} height={item.height}
              alt={index === 0 ? r.photoOf(recipe.title) : ''} loading={index === 0 ? 'eager' : 'lazy'} />
          ))}
        </div>
      )}
      <header className="recipe-head">
        <div className="head-row">
          <h1>{recipe.title}</h1>
        </div>
        {facts.length > 0 && <p className="facts">{minutes !== null && <ClockIcon />}{facts.join(' · ')}</p>}
      </header>
      {credited.length > 0 && (
        <p className="subtle small m-0">
          {credited.map((item, index) => (
            <span key={item.id}>{index > 0 && ' · '}<PhotoCredit credit={item.credit} license={item.license} url={item.source_url} /></span>
          ))}
        </p>
      )}
      {recipe.description && <p className="lead">{recipe.description}</p>}

      <div className="cols">
        <section aria-labelledby="ingredients-heading">
          <div className="portions">
            <h2 id="ingredients-heading" className="m-0">{r.ingredients}</h2>
            <span className="spacer" />
            <span className="stepper" role="group" aria-label={r.servings}>
              <button type="button" className="button small" onClick={() => setServings((n) => Math.max(1, n - 1))}
                disabled={servings <= 1} aria-label={r.fewer}><MinusIcon /></button>
              <output aria-live="polite">{r.servingsCount(servings)}</output>
              <button type="button" className="button small" onClick={() => setServings((n) => Math.min(999, n + 1))}
                aria-label={r.more}><PlusIcon /></button>
            </span>
          </div>
          {recipe.ingredients.length === 0 ? <p className="subtle">{r.noIngredients}</p> : (
            sections(recipe.ingredients).map((section, index) => (
              <div key={index}>
                {section.title && <h3 className="label">{section.title}</h3>}
                <ul className="group ingredients">
                  {section.items.map((item) => (
                    <li key={item.id} className="row">
                      <span className="amount">{amountText(item, locale, servings, recipe.servings)}</span>
                      <span className="main">
                        <span className="title">{ingredientName(item, servings, recipe.servings)}</span>
                        {item.note && <span className="meta">, {item.note}</span>}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            ))
          )}
        </section>
        <section aria-labelledby="steps-heading">
          <h2 id="steps-heading">{r.steps}</h2>
          {recipe.steps.length === 0 ? <p className="subtle">{r.noSteps}</p> : (
            <ol className="steps">
              {recipe.steps.map((step, index) => <li key={index}><p className="m-0 pre-line">{step}</p></li>)}
            </ol>
          )}
        </section>
      </div>

      {recipe.source_license ? (
        <p className="subtle small">
          <SourceLine source={recipe.source_url && /wikibooks\.org/.test(recipe.source_url) ? 'wikibooks' : null}
            url={recipe.source_url} credit={recipe.source_credit ?? null} license={recipe.source_license}
            licenseUrl={recipe.source_license_url ?? null} note={recipe.source_note} />
        </p>
      ) : recipe.source_url && (
        <p className="subtle small source">
          {r.source}: <a href={recipe.source_url} target="_blank" rel="noopener noreferrer">{recipe.source_name || new URL(recipe.source_url).hostname}</a>
        </p>
      )}
      <p className="print-link"><PrintButton /></p>
    </article>
  );
}
