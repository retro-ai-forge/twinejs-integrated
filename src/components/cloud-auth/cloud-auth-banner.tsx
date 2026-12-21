import * as React from 'react';
import {IconCloud, IconCloudOff} from '@tabler/icons';
import {
	isTutorialEditor,
	listenForTutorialLogin,
	requestTutorialLogin
} from '../../util/tutorial-editor';
import {storiesWaitForLogin} from '../../util/story-owners';
import './cloud-auth-banner.css';

export type AuthState = 'checking' | 'authenticated' | 'unauthenticated';

export const CloudAuthBanner: React.FC = () => {
	const [authState, setAuthState] = React.useState<AuthState>('checking');
	const [address, setAddress] = React.useState<string>('');
	const [dismissed, setDismissed] = React.useState(false);
	const tutorial = isTutorialEditor();

	// In the tutorial page: when the page says the player logged in and this
	// editor still thinks not, load again - the login bar, cloud sync and
	// image addresses all read the login once, at the start.
	const authRef = React.useRef(authState);

	authRef.current = authState;
	React.useEffect(
		() =>
			listenForTutorialLogin(() => {
				if (authRef.current === 'unauthenticated') {
					window.location.reload();
				}
			}),
		[]
	);

	React.useEffect(() => {
		let cancelled = false;

		async function check() {
			try {
				const res = await fetch('/api/auth/me', {credentials: 'include'});
				if (cancelled) return;
				if (res.ok) {
					const data = await res.json();
					setAddress(data.address || '');
					setAuthState('authenticated');
				} else {
					setAuthState('unauthenticated');
				}
			} catch {
				if (!cancelled) setAuthState('unauthenticated');
			}
		}

		check();
		return () => {
			cancelled = true;
		};
	}, []);

	if (authState === 'checking' || dismissed) return null;

	if (authState === 'authenticated') {
		const short = address
			? `${address.slice(0, 6)}…${address.slice(-4)}`
			: '';
		return (
			<div className="cloud-auth-banner cloud-auth-ok">
				<IconCloud size={16} />
				<span>Cloud save active{short ? ` · ${short}` : ''}</span>
			</div>
		);
	}

	const loginUrl = `/?redirect=${encodeURIComponent('/twine/')}`;

	return (
		<div className="cloud-auth-banner cloud-auth-warn">
			<IconCloudOff size={16} />
			<span>
				Stories are only saved in this browser.{' '}
				{tutorial ? (
					// The tutorial page logs in with its own header button.
					<button
						className="cloud-auth-link cloud-auth-link-button"
						onClick={requestTutorialLogin}
					>
						Login
					</button>
				) : (
					<a href={loginUrl} className="cloud-auth-link">
						Login
					</a>
				)}{' '}
				{storiesWaitForLogin()
					? 'to see your saved stories.'
					: 'to enable cloud save.'}
			</span>
			<button
				className="cloud-auth-dismiss"
				onClick={() => setDismissed(true)}
				title="Dismiss"
			>
				×
			</button>
		</div>
	);
};
