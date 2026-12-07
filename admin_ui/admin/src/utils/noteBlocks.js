const IMAGE_LINE_REGEX = /^!\[([^\]]*)\]\(((?:https?:\/\/|\/uploads\/)[^)\s]+)\)$/;
const SUBTOPIC_LINE_REGEX = /^#{2,3}\s+(.+)$/;

const createBlockId = () =>
    (typeof crypto !== 'undefined' && crypto.randomUUID)
        ? crypto.randomUUID()
        : `blk-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

export const makeBlock = (type, extra = {}) => ({
    id: createBlockId(),
    type, // 'heading' | 'paragraph' | 'image'
    text: '',
    url: '',
    caption: '',
    ...extra,
});

const sanitizeAlt = (text = '') =>
    text
        .split('[').join('')
        .split(']').join('')
        .split('(').join('')
        .split(')').join('')
        .trim();

export const parseContentToBlocks = (content = '') => {
    if (!content || !content.trim()) {
        return [makeBlock('paragraph')];
    }

    const lines = content.replace(/\r\n/g, '\n').split('\n');
    const blocks = [];
    let paragraphBuffer = [];

    const flushParagraph = () => {
        const joined = paragraphBuffer.join('\n').trim();
        if (joined) {
            blocks.push(makeBlock('paragraph', { text: joined }));
        }
        paragraphBuffer = [];
    };

    for (const rawLine of lines) {
        const trimmed = rawLine.trim();
        const imgMatch = trimmed.match(IMAGE_LINE_REGEX);
        if (imgMatch) {
            flushParagraph();
            blocks.push(
                makeBlock('image', {
                    caption: imgMatch[1] === 'Note image' ? '' : imgMatch[1],
                    url: imgMatch[2],
                })
            );
            continue;
        }

        const headingMatch = trimmed.match(SUBTOPIC_LINE_REGEX);
        if (headingMatch) {
            flushParagraph();
            blocks.push(makeBlock('heading', { text: headingMatch[1].trim() }));
            continue;
        }

        if (trimmed === '' && paragraphBuffer.length > 0 && paragraphBuffer[paragraphBuffer.length - 1] === '') {
            flushParagraph();
            continue;
        }

        paragraphBuffer.push(rawLine);
    }

    flushParagraph();
    return blocks.length > 0 ? blocks : [makeBlock('paragraph')];
};

export const serializeBlocksToContent = (blocks = []) => {
    const parts = [];
    for (const block of blocks) {
        if (block.type === 'heading') {
            const title = (block.text || '').trim();
            if (title) parts.push(`## ${title}`);
        } else if (block.type === 'paragraph') {
            const body = (block.text || '').trim();
            if (body) parts.push(body);
        } else if (block.type === 'image' && block.url) {
            const alt = sanitizeAlt(block.caption) || 'Note image';
            const safeUrl = String(block.url).replace(/[()]/g, (ch) => encodeURIComponent(ch));
            parts.push(`![${alt}](${safeUrl})`);
        }
    }
    return parts.join('\n\n').trim();
};
