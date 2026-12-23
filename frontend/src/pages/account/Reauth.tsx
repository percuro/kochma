import { OidcButton } from '../../components/OidcButton';
import { useOidcLabel } from '../../hooks/useOidcLabel';
import { useT } from '../../i18n';
import { errorText } from '../../lib/api';
import { needsReauth } from '../../lib/oidc';

/** "Confirm with …": the provider asks for the login again and sends the browser back to this sheet. */
function ReauthPrompt() {
  const a = useT().account;
  const provider = useOidcLabel();
  return (
    <div className="form">
      <p className="m-0" role="alert">{a.reauthNeeded(provider)}</p>
      <OidcButton action="confirm" primary body={() => ({ purpose: 'reauth', return_to: '/profile' })} />
    </div>
  );
}

/** Why a change to the account did not work; without a password the way to the provider instead. */
export function Refusal({ error }: { error: unknown }) {
  if (!error) return null;
  return needsReauth(error) ? <ReauthPrompt /> : <p className="error m-0" role="alert">{errorText(error)}</p>;
}
