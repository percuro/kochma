import { Link } from 'react-router-dom';
import { CopyField } from '../components/CopyField';
import { ChevronLeftIcon } from '../components/Icons';
import { useGroupId } from '../hooks/useGroupData';
import { useT } from '../i18n';

/** "Put milk on the list" without opening the app: a shortcut for Siri, and a command for Home Assistant. */
export function AssistantsPage() {
  const t = useT();
  const a = t.assistants;
  const gid = useGroupId();
  const url = `${window.location.origin}/api/v1/groups/${gid}/shopping`;
  const yaml = [
    'rest_command:',
    '  recipes_add_to_list:',
    `    url: ${url}`,
    '    method: post',
    '    headers:',
    `      Authorization: "Bearer ${a.yourKey}"`,
    '    content_type: application/json',
    `    payload: '{"text": "{{ text }}"}'`,
  ].join('\n');
  return (
    <>
      <p className="m-0"><Link className="back" to="../../more" relative="path"><ChevronLeftIcon />{t.nav.more}</Link></p>
      <h1>{a.title}</h1>
      <p className="subtle">{a.intro}</p>
      <section className="card" aria-labelledby="key-heading">
        <h2 id="key-heading" className="mt-0">{a.keyTitle}</h2>
        <p>{a.keyText}</p>
        <p className="m-0"><Link className="button" to="/profile?open=keys">{a.keyLink}</Link></p>
      </section>
      <section className="card" aria-labelledby="siri-heading">
        <h2 id="siri-heading" className="mt-0">{a.siriTitle}</h2>
        <ol className="steps">{a.siriSteps.map((step) => <li key={step}><p className="m-0">{step}</p></li>)}</ol>
        <CopyField value={url} label={a.address} copy={a.copyAddress} copied={t.common.copied} />
        <p className="subtle small">{a.siriAfter}</p>
      </section>
      <details className="mt-1">
        <summary className="link-button">{a.haTitle}</summary>
        <div className="card">
          <p className="mt-0">{a.haText}</p>
          <CopyField value={yaml} label={a.haCode} copy={a.copyCode} copied={t.common.copied} rows={8} />
          <p className="subtle small">{a.haAfter}</p>
        </div>
      </details>
      <p className="subtle small">{a.care}</p>
    </>
  );
}
