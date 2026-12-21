import * as React from 'react';
import {Passage} from '../../store/stories';
import {
	firstImageName,
	imagePublicUrl,
	onImageChanged
} from '../../util/twine-images';

export interface PassageThumbnailProps {
	passage: Passage;
}

// Renders the passage's first referenced image as a card thumbnail, or nothing
// if the passage has no image. Kept in its own file so the upstream PassageCard
// needs only a one-line mount. Styled by `.passage-card-thumb` in
// styles/wudlands.css.
export const PassageThumbnail: React.FC<PassageThumbnailProps> = ({passage}) => {
	const thumbName = React.useMemo(
		() => firstImageName(passage.text),
		[passage.text]
	);

	const [, rerender] = React.useReducer((count: number) => count + 1, 0);

	React.useEffect(
		() => (thumbName ? onImageChanged(rerender) : undefined),
		[thumbName]
	);

	if (!thumbName) {
		return null;
	}

	const src = imagePublicUrl(passage.story, thumbName, true);

	// Keyed by its address: one hidden because it was missing shows once it is
	// uploaded.
	return (
		<img
			key={src}
			alt=""
			className="passage-card-thumb"
			draggable={false}
			src={src}
			onError={event => {
				(event.target as HTMLImageElement).style.display = 'none';
			}}
		/>
	);
};
