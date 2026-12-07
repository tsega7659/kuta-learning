import { resolveAssetUrl } from '../../services/api';

const IMAGE_OR_HEADING_TOKEN = /(!\[[^\]]*\]\((?:https?:\/\/|\/uploads\/)[^)\s]+\)|^#{2,3}\s+[^\n]+$)/gm;

const getImageUrl = (markdown) => {
    const match = markdown.match(/^!\[([^\]]*)\]\(((?:https?:\/\/|\/uploads\/)[^)\s]+)\)$/);
    if (!match) return null;

    const rawUrl = match[2];
    if (rawUrl.startsWith('/uploads/')) {
        return { alt: match[1], src: resolveAssetUrl(rawUrl) };
    }

    try {
        const url = new URL(rawUrl);
        if (!['https:', 'http:'].includes(url.protocol)) return null;
        return { alt: match[1], src: url.toString() };
    } catch {
        return null;
    }
};

const getSubtopic = (token) => {
    const match = token.match(/^#{2,3}\s+(.+)$/);
    return match ? match[1].trim() : null;
};

export default function RichNoteContent({ content }) {
    if (!content) return null;

    return (
        <div className="space-y-3 text-sm leading-6 text-gray-700">
            {content.split(IMAGE_OR_HEADING_TOKEN).map((part, index) => {
                const trimmed = (part || '').trim();
                if (!trimmed) return null;

                const image = getImageUrl(trimmed);
                if (image) {
                    const showCaption = image.alt && image.alt !== 'Note image';
                    return (
                        <figure key={`${image.src}-${index}`} className="my-2 space-y-1.5 text-center">
                            <img
                                src={image.src}
                                alt={image.alt}
                                loading="lazy"
                                className="mx-auto h-auto max-h-80 max-w-full rounded-xl object-contain"
                            />
                            {showCaption && (
                                <figcaption className="text-xs font-semibold text-gray-500">
                                    {image.alt}
                                </figcaption>
                            )}
                        </figure>
                    );
                }

                const subtopic = getSubtopic(trimmed);
                if (subtopic) {
                    return (
                        <h4
                            key={`subtopic-${index}`}
                            className="border-l-4 border-[#f26522] pl-2.5 text-base font-extrabold text-[#0c3b6b]"
                        >
                            {subtopic}
                        </h4>
                    );
                }

                return (
                    <p key={`text-${index}`} className="whitespace-pre-wrap">
                        {trimmed}
                    </p>
                );
            })}
        </div>
    );
}
