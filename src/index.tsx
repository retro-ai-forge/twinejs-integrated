import * as React from 'react';
import * as ReactDOM from 'react-dom';
import {App} from './app';
import './util/i18n';
import {listenForTutorialStep} from './util/tutorial-editor';

// Inside the tutorial page: hear which step it shows from the start, before any story is open.
listenForTutorialStep();

ReactDOM.render(
	<React.StrictMode>
		<App />
	</React.StrictMode>,
	document.getElementById('root')
);
