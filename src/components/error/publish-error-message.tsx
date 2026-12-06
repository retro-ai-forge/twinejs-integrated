import * as React from 'react';
import {ErrorMessage} from './error-message';

/**
 * Why a story didn't start (Test, Run here, Play). A test party's problems
 * (util/test-party.ts TestPartyProblems) are listed under the message.
 */
export const PublishErrorMessage: React.FC<{error: Error}> = ({error}) => {
	const problems = (error as {problems?: unknown}).problems;

	return (
		<ErrorMessage>
			<p>{error.message}</p>
			{Array.isArray(problems) && (
				<ul className="problems">
					{problems.map((problem, index) => (
						<li key={index}>{String(problem)}</li>
					))}
				</ul>
			)}
		</ErrorMessage>
	);
};
