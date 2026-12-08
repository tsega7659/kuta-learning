import { useEffect, useRef, useState } from 'react';
import {
    ArrowDownIcon,
    ArrowDownTrayIcon,
    ArrowPathIcon,
    ArrowUpIcon,
    BookOpenIcon,
    DocumentTextIcon,
    EyeIcon,
    PencilSquareIcon,
    PhotoIcon,
    PlusIcon,
    TrashIcon,
    XMarkIcon,
} from '@heroicons/react/24/outline';
import api, { resolveAssetUrl } from '../../services/api';
import { UPLOAD_LIMITS_MB, validateFileByKind } from '../../constants/uploadLimits';
import RichNoteContent from '../../components/RichNoteContent';
import {
    makeBlock,
    parseContentToBlocks,
    serializeBlocksToContent,
} from '../../utils/noteBlocks';

const PROGRAM_GRADES = [6, 8, 12];
const HIGH_SCHOOL_GRADES = [9, 10, 11, 12];
const STREAMS = ['NATURAL', 'SOCIAL', 'COMMON'];

const getErrorMessage = (error, fallback) =>
    error.response?.data?.message || fallback;

const makeSubjectPayload = ({ name, description, programGrade, stream }) => ({
    name: name.trim(),
    gradeLevels: programGrade === 12 ? HIGH_SCHOOL_GRADES : [programGrade],
    stream: programGrade === 12 ? stream : null,
    description: description.trim() || null,
    icon: null,
    color: '#0F4C81',
});

export default function AdminShortNotes() {
    const [programGrade, setProgramGrade] = useState(6);
    const [stream, setStream] = useState('NATURAL');
    const [curriculumGrade, setCurriculumGrade] = useState(6);
    const [subjects, setSubjects] = useState([]);
    const [subjectId, setSubjectId] = useState('');
    const [chapters, setChapters] = useState([]);
    const [examTopics, setExamTopics] = useState([]);
    const [chapterId, setChapterId] = useState('');
    const [loadingSubjects, setLoadingSubjects] = useState(true);
    const [loadingChapters, setLoadingChapters] = useState(false);
    const [loadingExamTopics, setLoadingExamTopics] = useState(false);

    const [showSubjectForm, setShowSubjectForm] = useState(false);
    const [showChapterForm, setShowChapterForm] = useState(false);
    const [editingChapter, setEditingChapter] = useState(null);
    const [subjectName, setSubjectName] = useState('');
    const [subjectDescription, setSubjectDescription] = useState('');
    const [chapterTitle, setChapterTitle] = useState('');
    const [chapterDescription, setChapterDescription] = useState('');

    const [noteTitle, setNoteTitle] = useState('');
    const [noteTopicId, setNoteTopicId] = useState('');
    const [newExamTopicName, setNewExamTopicName] = useState('');
    const [creatingExamTopic, setCreatingExamTopic] = useState(false);
    const [noteSubtitle, setNoteSubtitle] = useState('');
    const [noteDescription, setNoteDescription] = useState('');
    const [contentBlocks, setContentBlocks] = useState([makeBlock('paragraph')]);
    const [previewNoteText, setPreviewNoteText] = useState(false);
    const [objectivesText, setObjectivesText] = useState('');
    const pdfInputRef = useRef(null);
    const imageInputRef = useRef(null);
    const imageInsertTargetRef = useRef({ mode: 'append', index: null });
    const [pdfFile, setPdfFile] = useState(null);
    const [existingPdfUrl, setExistingPdfUrl] = useState('');
    const [existingFileSize, setExistingFileSize] = useState('');
    const [uploadingImage, setUploadingImage] = useState(false);
    const [isPremium, setIsPremium] = useState(false);
    const [savingSubject, setSavingSubject] = useState(false);
    const [savingChapter, setSavingChapter] = useState(false);
    const [savingNote, setSavingNote] = useState(false);
    const [noteModalOpen, setNoteModalOpen] = useState(false);
    const [editingNote, setEditingNote] = useState(null);
    const [noteMode, setNoteMode] = useState('text');
    const [modalError, setModalError] = useState('');
    const [error, setError] = useState('');
    const [success, setSuccess] = useState('');

    const curriculumGradeForApi = programGrade === 12 ? 12 : programGrade;
    const selectedCurriculumGrade = programGrade === 12 ? curriculumGrade : programGrade;
    const selectedSubject = subjects.find((subject) => subject.id === subjectId);
    const selectedChapter = chapters.find((chapter) => chapter.id === chapterId);

    useEffect(() => {
        let current = true;
        const requestStream = programGrade === 12 ? stream : 'COMMON';

        api.get('/short-notes/subjects', {
            params: { gradeLevel: curriculumGradeForApi, stream: requestStream },
        })
            .then(({ data }) => {
                if (!current) return;
                const availableSubjects = (data.subjects || [])
                    .filter((subject) => subject.availableGrades?.includes(selectedCurriculumGrade))
                    .sort((a, b) => a.name.localeCompare(b.name));
                setSubjects(availableSubjects);
                setSubjectId((currentId) => (
                    availableSubjects.some((subject) => subject.id === currentId)
                        ? currentId
                        : availableSubjects[0]?.id || ''
                ));
                setLoadingExamTopics(availableSubjects.length > 0);
                setChapters([]);
                setChapterId('');
                setLoadingChapters(availableSubjects.length > 0);
            })
            .catch((requestError) => {
                if (!current) return;
                setSubjects([]);
                setSubjectId('');
                setChapters([]);
                setChapterId('');
                setExamTopics([]);
                setNoteTopicId('');
                setLoadingExamTopics(false);
                setLoadingChapters(false);
                setError(getErrorMessage(requestError, 'Could not load subjects.'));
            })
            .finally(() => {
                if (current) setLoadingSubjects(false);
            });

        return () => {
            current = false;
        };
    }, [curriculumGradeForApi, programGrade, selectedCurriculumGrade, stream]);

    useEffect(() => {
        if (!selectedSubject) return undefined;

        let current = true;
        api.get(`/short-notes/subjects/${subjectId}`, {
            params: {
                gradeLevel: curriculumGradeForApi,
                grade: selectedCurriculumGrade,
                stream: programGrade === 12 ? stream : 'COMMON',
            },
        })
            .then(({ data }) => {
                if (!current) return;
                const availableChapters = data.chapters || [];
                setChapters(availableChapters);
                setChapterId((currentId) => (
                    availableChapters.some((chapter) => chapter.id === currentId)
                        ? currentId
                        : availableChapters[0]?.id || ''
                ));
            })
            .catch((requestError) => {
                if (!current) return;
                setChapters([]);
                setChapterId('');
                setError(getErrorMessage(requestError, 'Could not load chapters for this subject.'));
            })
            .finally(() => {
                if (current) setLoadingChapters(false);
            });

        return () => {
            current = false;
        };
    }, [curriculumGradeForApi, programGrade, selectedCurriculumGrade, selectedSubject, stream, subjectId]);

    useEffect(() => {
        if (!subjectId) return undefined;

        let current = true;
        api.get('/short-notes/topics', {
            params: { subjectId, gradeLevel: selectedCurriculumGrade },
        })
            .then(({ data }) => {
                if (!current) return;
                const topics = data.topics || [];
                setExamTopics(topics);
                setNoteTopicId((currentTopicId) => (
                    topics.some((topic) => topic.id === currentTopicId) ? currentTopicId : ''
                ));
            })
            .catch((requestError) => {
                if (!current) return;
                setExamTopics([]);
                setNoteTopicId('');
                setError(getErrorMessage(requestError, 'Could not load aligned exam topics.'));
            })
            .finally(() => {
                if (current) setLoadingExamTopics(false);
            });

        return () => {
            current = false;
        };
    }, [selectedCurriculumGrade, subjectId]);

    const changeProgramGrade = (event) => {
        const nextGrade = Number(event.target.value);
        setProgramGrade(nextGrade);
        setCurriculumGrade(nextGrade === 12 ? 9 : nextGrade);
        setSubjects([]);
        setSubjectId('');
        setExamTopics([]);
        setNoteTopicId('');
        setLoadingExamTopics(false);
        setChapters([]);
        setChapterId('');
        setShowChapterForm(false);
        setEditingChapter(null);
        setLoadingSubjects(true);
        setLoadingChapters(false);
        setError('');
        setSuccess('');
    };

    const changeStream = (event) => {
        setStream(event.target.value);
        setSubjects([]);
        setSubjectId('');
        setExamTopics([]);
        setNoteTopicId('');
        setLoadingExamTopics(false);
        setChapters([]);
        setChapterId('');
        setShowChapterForm(false);
        setEditingChapter(null);
        setLoadingSubjects(true);
        setLoadingChapters(false);
        setError('');
        setSuccess('');
    };

    const changeCurriculumGrade = (event) => {
        setCurriculumGrade(Number(event.target.value));
        setExamTopics([]);
        setNoteTopicId('');
        setLoadingExamTopics(Boolean(subjectId));
        setChapters([]);
        setChapterId('');
        setShowChapterForm(false);
        setEditingChapter(null);
        setLoadingChapters(true);
        setError('');
        setSuccess('');
    };

    const changeSubject = (event) => {
        setSubjectId(event.target.value);
        setExamTopics([]);
        setNoteTopicId('');
        setLoadingExamTopics(Boolean(event.target.value));
        setChapters([]);
        setChapterId('');
        setShowChapterForm(false);
        setEditingChapter(null);
        setLoadingChapters(true);
        setError('');
        setSuccess('');
    };

    const insertTextBlock = (type, afterIndex = null) => {
        const nextBlock = makeBlock(type);
        setContentBlocks((prev) => {
            if (afterIndex === null || afterIndex < 0 || afterIndex >= prev.length) {
                return [...prev, nextBlock];
            }
            const next = [...prev];
            next.splice(afterIndex + 1, 0, nextBlock);
            return next;
        });
    };

    const updateBlockField = (index, field, value) => {
        setContentBlocks((prev) => prev.map((blk, i) => (i === index ? { ...blk, [field]: value } : blk)));
    };

    const moveBlock = (index, direction) => {
        const target = index + direction;
        setContentBlocks((prev) => {
            if (target < 0 || target >= prev.length) return prev;
            const next = [...prev];
            const [moved] = next.splice(index, 1);
            next.splice(target, 0, moved);
            return next;
        });
    };

    const removeBlock = (index) => {
        setContentBlocks((prev) => {
            const next = prev.filter((_, i) => i !== index);
            return next.length > 0 ? next : [makeBlock('paragraph')];
        });
    };

    const triggerImagePicker = (mode = 'append', index = null) => {
        imageInsertTargetRef.current = { mode, index };
        imageInputRef.current?.click();
    };

    const uploadNoteImage = async (event) => {
        const file = event.target.files?.[0];
        event.target.value = '';
        if (!file) return;

        const supportedImageTypes = new Set(['image/jpeg', 'image/png', 'image/gif', 'image/webp']);
        if (!supportedImageTypes.has(file.type.toLowerCase())) {
            setModalError('Choose a JPG, PNG, GIF, or WebP image.');
            return;
        }
        const fileError = validateFileByKind(file);
        if (fileError) {
            setModalError(fileError);
            return;
        }

        setModalError('');
        setUploadingImage(true);
        try {
            const formData = new FormData();
            formData.append('file', file);
            const { data } = await api.post('/upload', formData, {
                headers: { 'Content-Type': 'multipart/form-data' },
            });
            const uploadedUrl = typeof data?.url === 'string' ? data.url.trim() : '';
            const isRelativeUpload = /^\/uploads\/[^\s]+$/.test(uploadedUrl);
            let isHttpUrl = false;
            if (!isRelativeUpload && uploadedUrl) {
                try {
                    const parsed = new URL(uploadedUrl);
                    isHttpUrl = parsed.protocol === 'https:' || parsed.protocol === 'http:';
                } catch {
                    isHttpUrl = false;
                }
            }
            if (!isRelativeUpload && !isHttpUrl) {
                throw new Error('The image upload returned an unsupported image URL.');
            }

            const { mode, index } = imageInsertTargetRef.current;
            const cleanUrl = uploadedUrl;

            setContentBlocks((prev) => {
                if (mode === 'replace' && index !== null && prev[index]) {
                    return prev.map((blk, i) => (i === index ? { ...blk, url: cleanUrl } : blk));
                }
                const imageBlock = makeBlock('image', { url: cleanUrl, caption: '' });
                if (mode === 'after' && index !== null && index >= 0 && index < prev.length) {
                    const next = [...prev];
                    next.splice(index + 1, 0, imageBlock);
                    return next;
                }
                // Drop empty single trailing placeholder when appending first image to an empty note? Keep existing text if typed; only replace if single empty paragraph? Better: append cleanly or if single empty paragraph? No, keep empty paragraph only if they want text above, or append below!
                return [...prev, imageBlock];
            });
        } catch (requestError) {
            setModalError(getErrorMessage(requestError, 'Could not upload this image.'));
        } finally {
            setUploadingImage(false);
        }
    };

    const createSubject = async (event) => {
        event.preventDefault();
        if (!subjectName.trim()) {
            setError('Enter a subject title.');
            return;
        }
        setError('');
        setSuccess('');
        setSavingSubject(true);

        try {
            const { data } = await api.post(
                '/national-exams/subjects',
                makeSubjectPayload({ name: subjectName, description: subjectDescription, programGrade, stream }),
            );
            setSubjects((currentSubjects) => [...currentSubjects, {
                ...data,
                availableGrades: data.gradeLevels,
                totalChapters: 0,
            }].sort((a, b) => a.name.localeCompare(b.name)));
            setSubjectId(data.id);
            setExamTopics([]);
            setNoteTopicId('');
            setLoadingExamTopics(true);
            setChapters([]);
            setChapterId('');
            setSubjectName('');
            setSubjectDescription('');
            setShowSubjectForm(false);
            setSuccess(`Subject “${data.name}” added.`);
        } catch (requestError) {
            setError(getErrorMessage(requestError, 'Could not create this subject.'));
        } finally {
            setSavingSubject(false);
        }
    };

    const openCreateChapterForm = () => {
        setEditingChapter(null);
        setChapterTitle('');
        setChapterDescription('');
        setShowChapterForm((visible) => !visible);
    };

    const openEditChapterForm = () => {
        if (!selectedChapter) return;
        setEditingChapter(selectedChapter);
        setChapterTitle(selectedChapter.title || '');
        setChapterDescription(selectedChapter.description || '');
        setShowChapterForm(true);
    };

    const saveChapter = async (event) => {
        event.preventDefault();
        if (!chapterTitle.trim()) {
            setError('Enter a chapter title.');
            return;
        }
        if (!selectedSubject) {
            setError('Choose a subject before creating a chapter.');
            return;
        }

        setError('');
        setSuccess('');
        setSavingChapter(true);
        const chapterStream = selectedSubject.stream === 'COMMON'
            ? 'COMMON'
            : (programGrade === 12 ? stream : null);

        try {
            if (editingChapter) {
                const { data } = await api.put(`/short-notes/chapters/${editingChapter.id}`, {
                    title: chapterTitle.trim(),
                    description: chapterDescription.trim() || null,
                    stream: chapterStream,
                });
                setChapters((currentChapters) => currentChapters.map((c) => (
                    c.id === data.id ? data : c
                )));
                setSuccess(`Chapter “${data.title}” updated.`);
            } else {
                const { data } = await api.post('/short-notes/chapters', {
                    subjectId,
                    gradeLevel: selectedCurriculumGrade,
                    stream: chapterStream,
                    title: chapterTitle.trim(),
                    description: chapterDescription.trim() || undefined,
                });
                setChapters((currentChapters) => [...currentChapters, { ...data, notes: [] }]);
                setChapterId(data.id);
                setSuccess(`Chapter “${data.title}” added.`);
            }
            setEditingChapter(null);
            setChapterTitle('');
            setChapterDescription('');
            setShowChapterForm(false);
        } catch (requestError) {
            setError(getErrorMessage(requestError, editingChapter ? 'Could not update this chapter.' : 'Could not create this chapter.'));
        } finally {
            setSavingChapter(false);
        }
    };

    const deleteChapter = async () => {
        if (!selectedChapter) return;
        const noteCount = selectedChapter.notes?.length || 0;
        const msg = noteCount > 0
            ? `Delete chapter “${selectedChapter.title}” and its ${noteCount} note(s)?`
            : `Delete chapter “${selectedChapter.title}”?`;
        if (!window.confirm(msg)) return;

        setError('');
        setSuccess('');
        try {
            await api.delete(`/short-notes/chapters/${selectedChapter.id}`);
            const remaining = chapters.filter((c) => c.id !== selectedChapter.id);
            setChapters(remaining);
            setChapterId(remaining[0]?.id || '');
            setShowChapterForm(false);
            setEditingChapter(null);
            setSuccess(`Chapter “${selectedChapter.title}” deleted.`);
        } catch (requestError) {
            setError(getErrorMessage(requestError, 'Could not delete this chapter.'));
        }
    };

    const openCreateNoteModal = () => {
        setError('');
        setModalError('');
        setSuccess('');
        setEditingNote(null);
        setNoteMode('text');
        setPreviewNoteText(false);
        setNoteTitle('');
        setNoteTopicId('');
        setNoteSubtitle('');
        setNoteDescription('');
        setContentBlocks([makeBlock('paragraph')]);
        setObjectivesText('');
        setPdfFile(null);
        setExistingPdfUrl('');
        setExistingFileSize('');
        if (pdfInputRef.current) pdfInputRef.current.value = '';
        setIsPremium(false);
        setNoteModalOpen(true);
    };

    const openEditNoteModal = (note) => {
        setError('');
        setModalError('');
        setSuccess('');
        setEditingNote(note);
        const isPdfOnly = Boolean(note.pdfUrl && !note.content);
        setNoteMode(isPdfOnly ? 'pdf' : 'text');
        setPreviewNoteText(false);
        setNoteTitle(note.title || '');
        setNoteTopicId(note.topicId || note.topic?.id || '');
        setNoteSubtitle(note.subtitle || '');
        setNoteDescription(note.description || '');
        setContentBlocks(parseContentToBlocks(note.content || ''));
        setObjectivesText(Array.isArray(note.learningObjectives) ? note.learningObjectives.join('\n') : '');
        setPdfFile(null);
        setExistingPdfUrl(note.pdfUrl || '');
        setExistingFileSize(note.fileSize || '');
        if (pdfInputRef.current) pdfInputRef.current.value = '';
        setIsPremium(Boolean(note.isPremium));
        setNoteModalOpen(true);
    };

    const handleCreateExamTopic = async () => {
        const name = newExamTopicName.trim();
        if (!name || !selectedSubject) return;

        setModalError('');
        setCreatingExamTopic(true);
        try {
            const { data } = await api.post('/short-notes/topics', {
                name,
                subjectId,
                gradeLevel: selectedCurriculumGrade,
            });
            if (!data.topic?.id) {
                throw new Error('The topic could not be created.');
            }
            setExamTopics((currentTopics) => (
                currentTopics.some((topic) => topic.id === data.topic.id)
                    ? currentTopics
                    : [...currentTopics, data.topic]
            ));
            setNoteTopicId(data.topic.id);
            setNewExamTopicName('');
        } catch (requestError) {
            setModalError(getErrorMessage(requestError, 'Could not create this topic.'));
        } finally {
            setCreatingExamTopic(false);
        }
    };

    const saveNote = async (event) => {
        event.preventDefault();
        setModalError('');
        setError('');
        setSuccess('');

        if (!selectedChapter) {
            setModalError('Choose a chapter before adding a short note.');
            return;
        }
        if (!noteTitle.trim()) {
            setModalError('Enter a short-note title.');
            return;
        }
        if (!noteTopicId || !examTopics.some((topic) => topic.id === noteTopicId)) {
            setModalError(
                examTopics.length > 0
                    ? 'Select an aligned exam topic for this short note.'
                    : 'No topics are available for this subject and grade. Add one above to continue.'
            );
            return;
        }

        const serializedContent = noteMode === 'text' ? serializeBlocksToContent(contentBlocks) : '';
        if (noteMode === 'text' && !serializedContent) {
            setModalError('Add at least one subtopic, paragraph, or image before saving.');
            return;
        }
        if (noteMode === 'pdf' && !pdfFile && !existingPdfUrl) {
            setModalError('Choose a PDF file to upload.');
            return;
        }
        if (pdfFile) {
            const isPdf = pdfFile.type === 'application/pdf' || pdfFile.name.toLowerCase().endsWith('.pdf');
            if (!isPdf) {
                setModalError('Only PDF files can be attached to a short note.');
                return;
            }
            const fileError = validateFileByKind(pdfFile);
            if (fileError) {
                setModalError(fileError);
                return;
            }
        }

        setSavingNote(true);
        try {
            let pdfUrl = noteMode === 'pdf' ? existingPdfUrl : null;
            let fileSize = noteMode === 'pdf' ? existingFileSize : null;
            if (noteMode === 'pdf' && pdfFile) {
                const formData = new FormData();
                formData.append('file', pdfFile);
                const { data: uploadedFile } = await api.post('/upload', formData, {
                    headers: { 'Content-Type': 'multipart/form-data' },
                });
                pdfUrl = uploadedFile.url;
                fileSize = `${(pdfFile.size / (1024 * 1024)).toFixed(1)} MB`;
            }

            const payload = {
                title: noteTitle.trim(),
                topicId: noteTopicId,
                subtitle: noteSubtitle.trim() || null,
                description: noteDescription.trim() || null,
                content: noteMode === 'text' ? serializedContent : null,
                learningObjectives: objectivesText.split('\n').map((item) => item.trim()).filter(Boolean),
                isPremium,
                pdfUrl: pdfUrl || null,
                fileSize: fileSize || null,
            };

            if (editingNote) {
                const { data } = await api.put(`/short-notes/notes/${editingNote.id}`, payload);
                setChapters((currentChapters) => currentChapters.map((chapter) => (
                    chapter.id === chapterId
                        ? {
                            ...chapter,
                            notes: (chapter.notes || []).map((n) => (n.id === data.id ? data : n)),
                        }
                        : chapter
                )));
                setSuccess(`Short note “${data.title}” updated.`);
            } else {
                const { data } = await api.post(`/short-notes/chapters/${chapterId}/notes`, payload);
                setChapters((currentChapters) => currentChapters.map((chapter) => (
                    chapter.id === chapterId
                        ? { ...chapter, notes: [...(chapter.notes || []), data] }
                        : chapter
                )));
                setSuccess(`Short note “${data.title}” added to ${selectedChapter.title}.`);
            }

            setEditingNote(null);
            setNoteTitle('');
            setNoteTopicId('');
            setNoteSubtitle('');
            setNoteDescription('');
            setContentBlocks([makeBlock('paragraph')]);
            setObjectivesText('');
            setPdfFile(null);
            setExistingPdfUrl('');
            setExistingFileSize('');
            if (pdfInputRef.current) pdfInputRef.current.value = '';
            setIsPremium(false);
            setNoteModalOpen(false);
        } catch (requestError) {
            setModalError(getErrorMessage(requestError, 'Could not save this short note.'));
        } finally {
            setSavingNote(false);
        }
    };

    const deleteNote = async (note) => {
        if (!window.confirm(`Delete short note “${note.title}”?`)) return;
        setError('');
        setSuccess('');
        try {
            await api.delete(`/short-notes/notes/${note.id}`);
            setChapters((currentChapters) => currentChapters.map((chapter) => (
                chapter.id === chapterId
                    ? { ...chapter, notes: (chapter.notes || []).filter((n) => n.id !== note.id) }
                    : chapter
            )));
            setSuccess(`Short note “${note.title}” deleted.`);
        } catch (requestError) {
            setError(getErrorMessage(requestError, 'Could not delete this short note.'));
        }
    };

    return (
        <div className="mx-auto max-w-7xl space-y-6 p-6 md:p-8">
            <header className="flex flex-wrap items-end justify-between gap-4">
                <div>
                    <p className="text-sm font-bold uppercase tracking-wider text-[#f26c24]">Content management</p>
                    <h1 className="mt-1 text-3xl font-extrabold text-[#0B3A63]">Short Notes</h1>
                    <p className="mt-2 text-gray-500">Create, edit, and manage student notes by grade, stream, subject, and chapter.</p>
                </div>
                <button
                    type="button"
                    onClick={openCreateNoteModal}
                    disabled={!selectedChapter}
                    className="inline-flex items-center gap-2 rounded-lg bg-[#0F4C81] px-4 py-3 text-sm font-extrabold text-white shadow-sm transition hover:bg-[#0B3A63] disabled:cursor-not-allowed disabled:opacity-50"
                >
                    <PlusIcon className="h-5 w-5" />
                    Add short note
                </button>
            </header>

            {error && (
                <div role="alert" className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 font-semibold text-red-700">
                    {error}
                </div>
            )}
            {success && (
                <div role="status" className="rounded-xl border border-[#0F4C81]/30 bg-[#edf4fa] px-4 py-3 font-semibold text-[#0B3A63]">
                    {success}
                </div>
            )}

            <section className="rounded-2xl border border-gray-200 bg-white p-5 shadow-sm">
                <div className="mb-4 flex items-center gap-2">
                    <DocumentTextIcon className="h-5 w-5 text-[#0F4C81]" />
                    <h2 className="text-lg font-extrabold text-[#0B3A63]">1. Choose grade and curriculum</h2>
                </div>
                <div className="grid gap-4 sm:grid-cols-2">
                    <label className="text-sm font-bold text-gray-600">
                        Student program
                        <select
                            value={programGrade}
                            onChange={changeProgramGrade}
                            className="mt-2 w-full rounded-xl border border-gray-200 bg-white px-3 py-3 text-gray-800 focus:border-[#0F4C81] focus:outline-none"
                        >
                            {PROGRAM_GRADES.map((grade) => (
                                <option key={grade} value={grade}>Grade {grade}</option>
                            ))}
                        </select>
                    </label>
                    {programGrade === 12 && (
                        <>
                            <label className="text-sm font-bold text-gray-600">
                                Stream
                                <select
                                    value={stream}
                                    onChange={changeStream}
                                    className="mt-2 w-full rounded-xl border border-gray-200 bg-white px-3 py-3 text-gray-800 focus:border-[#0F4C81] focus:outline-none"
                                >
                                    {STREAMS.map((item) => (
                                        <option key={item} value={item}>
                                            {item === 'COMMON' ? 'Common (Both Streams)' : `${item} Science`}
                                        </option>
                                    ))}
                                </select>
                            </label>
                            <label className="text-sm font-bold text-gray-600 sm:col-span-2">
                                Curriculum grade
                                <select
                                    value={curriculumGrade}
                                    onChange={changeCurriculumGrade}
                                    className="mt-2 w-full rounded-xl border border-gray-200 bg-white px-3 py-3 text-gray-800 focus:border-[#0F4C81] focus:outline-none"
                                >
                                    {HIGH_SCHOOL_GRADES.map((grade) => (
                                        <option key={grade} value={grade}>Grade {grade}</option>
                                    ))}
                                </select>
                            </label>
                        </>
                    )}
                </div>
            </section>

            <section className="rounded-2xl border border-gray-200 bg-white p-5 shadow-sm">
                <div className="mb-4 flex items-center justify-between gap-3">
                    <div className="flex items-center gap-2">
                        <BookOpenIcon className="h-5 w-5 text-[#0F4C81]" />
                        <h2 className="text-lg font-extrabold text-[#0B3A63]">2. Choose or add a subject</h2>
                    </div>
                    <button
                        type="button"
                        onClick={() => setShowSubjectForm((visible) => !visible)}
                        className="flex shrink-0 items-center gap-2 rounded-xl border border-[#0F4C81] px-3 py-2 text-sm font-bold text-[#0F4C81] hover:bg-[#edf4fa]"
                    >
                        <PlusIcon className="h-4 w-4" />
                        Add subject
                    </button>
                </div>

                <label className="block text-sm font-bold text-gray-600">
                    Subject
                    <select
                        value={subjectId}
                        onChange={changeSubject}
                        disabled={loadingSubjects || subjects.length === 0}
                        className="mt-2 w-full rounded-xl border border-gray-200 bg-white px-3 py-3 text-gray-800 focus:border-[#0F4C81] focus:outline-none disabled:bg-gray-100"
                    >
                        {loadingSubjects && <option value="">Loading subjects...</option>}
                        {!loadingSubjects && subjects.length === 0 && <option value="">No subjects yet — add one above</option>}
                        {subjects.map((subject) => (
                            <option key={subject.id} value={subject.id}>{subject.name}</option>
                        ))}
                    </select>
                </label>

                {showSubjectForm && (
                    <form onSubmit={createSubject} className="mt-4 grid gap-3 rounded-xl bg-gray-50 p-4 sm:grid-cols-2">
                        <label className="text-sm font-bold text-gray-600">
                            Subject title
                            <input
                                value={subjectName}
                                onChange={(event) => setSubjectName(event.target.value)}
                                required
                                className="mt-2 w-full rounded-lg border border-gray-200 bg-white px-3 py-2.5 font-normal text-gray-800"
                                placeholder="e.g. Mathematics"
                            />
                        </label>
                        <label className="text-sm font-bold text-gray-600">
                            Description <span className="font-normal text-gray-400">(optional)</span>
                            <input
                                value={subjectDescription}
                                onChange={(event) => setSubjectDescription(event.target.value)}
                                className="mt-2 w-full rounded-lg border border-gray-200 bg-white px-3 py-2.5 font-normal text-gray-800"
                            />
                        </label>
                        <div className="flex items-center gap-2 text-sm text-gray-500 sm:col-span-2">
                            This subject will be available for {programGrade === 12
                                ? `Grades 9–12, ${stream} stream`
                                : `Grade ${programGrade}`} short notes and national exams.
                        </div>
                        <button
                            type="submit"
                            disabled={savingSubject}
                            className="rounded-lg bg-[#0F4C81] px-4 py-2.5 font-bold text-white disabled:opacity-50 sm:col-span-2"
                        >
                            {savingSubject ? 'Adding subject...' : 'Create subject'}
                        </button>
                    </form>
                )}
            </section>

            <section className="rounded-2xl border border-gray-200 bg-white p-5 shadow-sm">
                <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-2">
                        <DocumentTextIcon className="h-5 w-5 text-[#0F4C81]" />
                        <h2 className="text-lg font-extrabold text-[#0B3A63]">3. Choose or manage a chapter</h2>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                        {selectedSubject && (
                            <span className="rounded-full bg-[#edf4fa] px-3 py-1 text-sm font-bold text-[#0F4C81]">
                                {selectedSubject.name} · Grade {selectedCurriculumGrade}
                            </span>
                        )}
                        {selectedChapter && (
                            <>
                                <button
                                    type="button"
                                    onClick={openEditChapterForm}
                                    className="inline-flex items-center gap-1 rounded-lg border border-gray-200 px-3 py-2 text-sm font-bold text-gray-700 hover:bg-[#edf4fa] hover:text-[#0F4C81]"
                                >
                                    <PencilSquareIcon className="h-4 w-4" />
                                    Edit chapter
                                </button>
                                <button
                                    type="button"
                                    onClick={deleteChapter}
                                    className="inline-flex items-center gap-1 rounded-lg border border-red-200 px-3 py-2 text-sm font-bold text-red-600 hover:bg-red-50"
                                >
                                    <TrashIcon className="h-4 w-4" />
                                    Delete
                                </button>
                            </>
                        )}
                        {selectedSubject && (
                            <button
                                type="button"
                                onClick={openCreateChapterForm}
                                className="rounded-lg border border-[#0F4C81] px-3 py-2 text-sm font-bold text-[#0F4C81] hover:bg-[#edf4fa]"
                            >
                                {showChapterForm && !editingChapter ? 'Cancel' : 'Add chapter'}
                            </button>
                        )}
                    </div>
                </div>

                {!selectedSubject ? (
                    <p className="text-sm text-gray-500">Select or create a subject to manage its chapters.</p>
                ) : (
                    <>
                        <label className="block text-sm font-bold text-gray-600">
                            Chapter
                            <select
                                value={chapterId}
                                onChange={(event) => {
                                    setChapterId(event.target.value);
                                    setShowChapterForm(false);
                                    setEditingChapter(null);
                                    setError('');
                                    setSuccess('');
                                }}
                                disabled={loadingChapters || chapters.length === 0}
                                className="mt-2 w-full rounded-xl border border-gray-200 bg-white px-3 py-3 text-gray-800 focus:border-[#0F4C81] focus:outline-none disabled:bg-gray-100"
                            >
                                {loadingChapters && <option value="">Loading chapters...</option>}
                                {!loadingChapters && chapters.length === 0 && <option value="">No chapters yet — add one above</option>}
                                {chapters.map((chapter) => (
                                    <option key={chapter.id} value={chapter.id}>{chapter.title}</option>
                                ))}
                            </select>
                        </label>

                        {showChapterForm && (
                            <form onSubmit={saveChapter} className="mt-4 grid gap-3 rounded-xl bg-gray-50 p-4 sm:grid-cols-2">
                                <label className="text-sm font-bold text-gray-600">
                                    {editingChapter ? 'Edit chapter title' : 'New chapter title'}
                                    <input
                                        value={chapterTitle}
                                        onChange={(event) => setChapterTitle(event.target.value)}
                                        required
                                        className="mt-2 w-full rounded-lg border border-gray-200 bg-white px-3 py-2.5 font-normal text-gray-800"
                                        placeholder="e.g. Chapter 1: Number Systems"
                                    />
                                </label>
                                <label className="text-sm font-bold text-gray-600">
                                    Description <span className="font-normal text-gray-400">(optional)</span>
                                    <input
                                        value={chapterDescription}
                                        onChange={(event) => setChapterDescription(event.target.value)}
                                        className="mt-2 w-full rounded-lg border border-gray-200 bg-white px-3 py-2.5 font-normal text-gray-800"
                                    />
                                </label>
                                <div className="flex items-center justify-end gap-2 sm:col-span-2">
                                    <button
                                        type="button"
                                        onClick={() => {
                                            setShowChapterForm(false);
                                            setEditingChapter(null);
                                        }}
                                        className="rounded-lg px-4 py-2.5 text-sm font-bold text-gray-600 hover:bg-gray-200"
                                    >
                                        Cancel
                                    </button>
                                    <button
                                        type="submit"
                                        disabled={savingChapter}
                                        className="rounded-lg bg-[#0F4C81] px-4 py-2.5 font-bold text-white disabled:opacity-50"
                                    >
                                        {savingChapter
                                            ? 'Saving chapter...'
                                            : editingChapter ? 'Update chapter' : 'Create chapter'}
                                    </button>
                                </div>
                            </form>
                        )}
                    </>
                )}
            </section>

            {selectedChapter && (
                <section className="rounded-2xl border border-gray-200 bg-white p-5 shadow-sm">
                    <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
                        <div>
                            <h2 className="text-lg font-extrabold text-[#0B3A63]">
                                4. Notes in “{selectedChapter.title}”
                            </h2>
                            <p className="text-xs font-semibold text-gray-500">
                                {(selectedChapter.notes || []).length} note(s) in this chapter
                            </p>
                        </div>
                        <button
                            type="button"
                            onClick={openCreateNoteModal}
                            className="inline-flex items-center gap-1.5 rounded-lg bg-[#F26522] hover:bg-[#d95314] px-3.5 py-2 text-xs font-extrabold text-white transition"
                        >
                            <PlusIcon className="h-4 w-4" />
                            Add note to chapter
                        </button>
                    </div>

                    {(!selectedChapter.notes || selectedChapter.notes.length === 0) ? (
                        <p className="rounded-xl border border-dashed border-gray-200 bg-gray-50 px-4 py-8 text-center text-sm text-gray-500">
                            No notes added to this chapter yet.
                        </p>
                    ) : (
                        <div className="divide-y divide-gray-100 rounded-xl border border-gray-200 overflow-hidden">
                            {selectedChapter.notes.map((note, idx) => (
                                <div key={note.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 bg-white hover:bg-gray-50">
                                    <div className="min-w-0 flex-1">
                                        <div className="flex flex-wrap items-center gap-2">
                                            <span className="inline-flex h-6 w-6 items-center justify-center rounded-md bg-[#0F4C81] text-[11px] font-black text-white">
                                                {idx + 1}
                                            </span>
                                            <span className="font-bold text-[#0B3A63] text-sm truncate">{note.title}</span>
                                            <span className="rounded bg-[#edf4fa] px-2 py-0.5 text-[10px] font-black uppercase text-[#0F4C81]">
                                                {note.pdfUrl ? 'PDF' : 'Text'}
                                            </span>
                                            <span className="rounded bg-violet-50 px-2 py-0.5 text-[10px] font-bold text-violet-700">
                                                {note.topic?.name || examTopics.find((topic) => topic.id === note.topicId)?.name || 'Topic unassigned'}
                                            </span>
                                            {note.isPremium && (
                                                <span className="rounded bg-orange-50 border border-orange-200 px-2 py-0.5 text-[10px] font-black uppercase text-[#d95314]">
                                                    Premium
                                                </span>
                                            )}
                                        </div>
                                        {note.subtitle && (
                                            <p className="mt-0.5 pl-8 text-xs text-gray-500">{note.subtitle}</p>
                                        )}
                                    </div>
                                    <div className="flex items-center gap-1.5 shrink-0">
                                        <button
                                            type="button"
                                            onClick={() => openEditNoteModal(note)}
                                            className="inline-flex items-center gap-1 rounded-lg border border-gray-200 px-2.5 py-1.5 text-xs font-bold text-[#0F4C81] hover:bg-[#edf4fa]"
                                        >
                                            <PencilSquareIcon className="h-3.5 w-3.5" />
                                            Edit
                                        </button>
                                        <button
                                            type="button"
                                            onClick={() => deleteNote(note)}
                                            className="inline-flex items-center gap-1 rounded-lg border border-red-200 px-2.5 py-1.5 text-xs font-bold text-red-600 hover:bg-red-50"
                                        >
                                            <TrashIcon className="h-3.5 w-3.5" />
                                            Delete
                                        </button>
                                    </div>
                                </div>
                            ))}
                        </div>
                    )}
                </section>
            )}

            {noteModalOpen && selectedChapter && (
                <div className="fixed inset-0 z-50 flex items-center justify-center bg-gray-950/55 p-3 sm:p-6">
                    <section role="dialog" aria-modal="true" aria-labelledby="short-note-modal-title" className="flex max-h-[92vh] w-full max-w-3xl flex-col overflow-hidden rounded-xl bg-white shadow-2xl">
                        <header className="flex items-center justify-between border-b border-gray-200 px-5 py-4 sm:px-7">
                            <div>
                                <h2 id="short-note-modal-title" className="text-xl font-extrabold text-[#0B3A63]">
                                    {editingNote ? 'Edit short note' : 'Add a short note'}
                                </h2>
                                <p className="mt-1 text-sm text-gray-500">For {selectedChapter.title}</p>
                            </div>
                            <button
                                type="button"
                                onClick={() => {
                                    setNoteModalOpen(false);
                                    setEditingNote(null);
                                }}
                                aria-label="Close note form"
                                className="rounded-lg p-2 text-gray-500 hover:bg-gray-100 hover:text-gray-800"
                            >
                                <XMarkIcon className="h-5 w-5" />
                            </button>
                        </header>
                        <div className="overflow-y-auto px-5 py-5 sm:px-7">
                            {modalError && (
                                <div role="alert" className="mb-4 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-bold text-red-700">
                                    {modalError}
                                </div>
                            )}

                            <div className="grid grid-cols-2 gap-2" role="group" aria-label="Note format">
                                <button
                                    type="button"
                                    onClick={() => {
                                        setNoteMode('text');
                                        setPdfFile(null);
                                        if (pdfInputRef.current) pdfInputRef.current.value = '';
                                        setModalError('');
                                    }}
                                    className={`rounded-lg border px-3 py-3 text-sm font-bold ${noteMode === 'text' ? 'border-[#0F4C81] bg-[#edf4fa] text-[#0F4C81]' : 'border-gray-200 text-gray-600 hover:bg-gray-50'}`}
                                >
                                    <DocumentTextIcon className="mx-auto mb-1 h-5 w-5" />Write text
                                </button>
                                <button
                                    type="button"
                                    onClick={() => {
                                        setNoteMode('pdf');
                                        setModalError('');
                                    }}
                                    className={`rounded-lg border px-3 py-3 text-sm font-bold ${noteMode === 'pdf' ? 'border-[#0F4C81] bg-[#edf4fa] text-[#0F4C81]' : 'border-gray-200 text-gray-600 hover:bg-gray-50'}`}
                                >
                                    <ArrowDownTrayIcon className="mx-auto mb-1 h-5 w-5" />Upload PDF
                                </button>
                            </div>

                            <form onSubmit={saveNote} className="mt-5 space-y-4">
                                <label className="block text-sm font-bold text-gray-600">
                                    Note title
                                    <input
                                        value={noteTitle}
                                        onChange={(event) => setNoteTitle(event.target.value)}
                                        required
                                        maxLength={180}
                                        className="mt-2 w-full rounded-xl border border-gray-200 px-3 py-3 font-normal text-gray-800 focus:border-[#0F4C81] focus:outline-none"
                                        placeholder="e.g. Worked examples"
                                    />
                                </label>
                                <label className="block text-sm font-bold text-gray-600">
                                    Topic for this note *
                                    <select
                                        value={noteTopicId}
                                        onChange={(event) => setNoteTopicId(event.target.value)}
                                        required
                                        disabled={loadingExamTopics}
                                        className="mt-2 w-full rounded-xl border border-gray-200 bg-white px-3 py-3 font-normal text-gray-800 focus:border-[#0F4C81] focus:outline-none disabled:bg-gray-100"
                                    >
                                        <option value="">
                                            {loadingExamTopics
                                                ? 'Loading topics...'
                                                : examTopics.length > 0
                                                    ? 'Select a topic'
                                                    : 'No topics available'}
                                        </option>
                                        {examTopics.map((topic) => (
                                            <option key={topic.id} value={topic.id}>
                                                {topic.name} ({topic.questionCount} exam questions)
                                            </option>
                                        ))}
                                    </select>
                                    <span className="mt-1 block text-xs font-normal text-gray-500">
                                        Topics are shared with the super admin. Add one here if none of the existing topics fit.
                                    </span>
                                </label>
                                <div className="flex flex-col gap-2 sm:flex-row">
                                    <input
                                        value={newExamTopicName}
                                        onChange={(event) => setNewExamTopicName(event.target.value)}
                                        maxLength={120}
                                        placeholder="Add a topic for this subject and grade"
                                        aria-label="New topic name"
                                        className="min-w-0 flex-1 rounded-xl border border-gray-200 px-3 py-2.5 font-normal text-gray-800 focus:border-[#0F4C81] focus:outline-none"
                                    />
                                    <button
                                        type="button"
                                        onClick={handleCreateExamTopic}
                                        disabled={creatingExamTopic || loadingExamTopics || !newExamTopicName.trim()}
                                        className="rounded-xl border border-[#0F4C81] px-4 py-2.5 text-sm font-bold text-[#0F4C81] hover:bg-[#edf4fa] disabled:cursor-not-allowed disabled:opacity-50"
                                    >
                                        {creatingExamTopic ? 'Adding topic...' : 'Add topic'}
                                    </button>
                                </div>
                                <label className="block text-sm font-bold text-gray-600">
                                    Subtitle <span className="font-normal text-gray-400">(optional)</span>
                                    <input
                                        value={noteSubtitle}
                                        onChange={(event) => setNoteSubtitle(event.target.value)}
                                        className="mt-2 w-full rounded-xl border border-gray-200 px-3 py-3 font-normal text-gray-800 focus:border-[#0F4C81] focus:outline-none"
                                    />
                                </label>
                                <label className="block text-sm font-bold text-gray-600">
                                    Description <span className="font-normal text-gray-400">(optional)</span>
                                    <textarea
                                        value={noteDescription}
                                        onChange={(event) => setNoteDescription(event.target.value)}
                                        rows={2}
                                        className="mt-2 w-full rounded-xl border border-gray-200 px-3 py-3 font-normal text-gray-800 focus:border-[#0F4C81] focus:outline-none"
                                    />
                                </label>
                                {noteMode === 'text' && (
                                    <div className="space-y-3 rounded-xl border border-gray-200 bg-gray-50/70 p-4">
                                        <div className="flex flex-wrap items-center justify-between gap-2">
                                            <div>
                                                <p className="text-sm font-extrabold text-[#0B3A63]">
                                                    Note sections (Subtopics, Paragraphs &amp; Images)
                                                </p>
                                                <p className="text-[11px] font-medium text-gray-500">
                                                    Add subtopics, paragraphs, or images anywhere and reorder them freely. Max image size: {UPLOAD_LIMITS_MB.image} MB.
                                                </p>
                                            </div>
                                            <div className="inline-flex rounded-lg border border-gray-200 bg-white p-0.5 text-xs font-bold">
                                                <button
                                                    type="button"
                                                    onClick={() => setPreviewNoteText(false)}
                                                    className={`rounded-md px-3 py-1.5 transition ${!previewNoteText ? 'bg-[#0F4C81] text-white' : 'text-gray-600 hover:text-[#0B3A63]'}`}
                                                >
                                                    Edit Blocks
                                                </button>
                                                <button
                                                    type="button"
                                                    onClick={() => setPreviewNoteText(true)}
                                                    className={`inline-flex items-center gap-1 rounded-md px-3 py-1.5 transition ${previewNoteText ? 'bg-[#0F4C81] text-white' : 'text-gray-600 hover:text-[#0B3A63]'}`}
                                                >
                                                    <EyeIcon className="h-3.5 w-3.5" />
                                                    Preview
                                                </button>
                                            </div>
                                        </div>

                                        <input
                                            ref={imageInputRef}
                                            type="file"
                                            accept="image/jpeg,image/png,image/gif,image/webp"
                                            onChange={uploadNoteImage}
                                            className="hidden"
                                        />

                                        {previewNoteText ? (
                                            <div className="rounded-xl border border-gray-200 bg-white p-4 min-h-36">
                                                {serializeBlocksToContent(contentBlocks) ? (
                                                    <RichNoteContent content={serializeBlocksToContent(contentBlocks)} />
                                                ) : (
                                                    <p className="text-xs text-gray-400">Nothing added yet. Switch to Edit Blocks to add subtopics, paragraphs, or images.</p>
                                                )}
                                            </div>
                                        ) : (
                                            <div className="space-y-3">
                                                {contentBlocks.map((block, idx) => (
                                                    <div key={block.id} className="space-y-2">
                                                        <div className="rounded-xl border border-gray-200 bg-white p-3 shadow-2xs">
                                                            <div className="mb-2 flex items-center justify-between gap-2">
                                                                <span className={`rounded px-2 py-0.5 text-[10px] font-black uppercase tracking-wider ${
                                                                    block.type === 'heading'
                                                                        ? 'bg-orange-50 text-[#d95314] border border-orange-200'
                                                                        : block.type === 'image'
                                                                            ? 'bg-[#edf4fa] text-[#0F4C81] border border-[#0F4C81]/20'
                                                                            : 'bg-gray-100 text-gray-600'
                                                                }`}>
                                                                    {block.type === 'heading' ? 'Subtopic' : block.type === 'image' ? 'Image' : 'Paragraph'}
                                                                </span>
                                                                <div className="flex items-center gap-1">
                                                                    <button
                                                                        type="button"
                                                                        disabled={idx === 0}
                                                                        onClick={() => moveBlock(idx, -1)}
                                                                        title="Move up"
                                                                        className="rounded p-1 text-gray-400 hover:bg-[#edf4fa] hover:text-[#0F4C81] disabled:opacity-30"
                                                                    >
                                                                        <ArrowUpIcon className="h-3.5 w-3.5" />
                                                                    </button>
                                                                    <button
                                                                        type="button"
                                                                        disabled={idx === contentBlocks.length - 1}
                                                                        onClick={() => moveBlock(idx, 1)}
                                                                        title="Move down"
                                                                        className="rounded p-1 text-gray-400 hover:bg-[#edf4fa] hover:text-[#0F4C81] disabled:opacity-30"
                                                                    >
                                                                        <ArrowDownIcon className="h-3.5 w-3.5" />
                                                                    </button>
                                                                    <button
                                                                        type="button"
                                                                        onClick={() => removeBlock(idx)}
                                                                        title="Remove section"
                                                                        className="rounded p-1 text-gray-400 hover:bg-red-50 hover:text-red-600"
                                                                    >
                                                                        <XMarkIcon className="h-3.5 w-3.5" />
                                                                    </button>
                                                                </div>
                                                            </div>

                                                            {block.type === 'heading' && (
                                                                <input
                                                                    type="text"
                                                                    value={block.text}
                                                                    onChange={(e) => updateBlockField(idx, 'text', e.target.value)}
                                                                    placeholder="Subtopic title (e.g. 1.1 Laws of Motion)"
                                                                    className="w-full rounded-lg border border-gray-200 border-l-4 border-l-[#F26522] px-3 py-2 text-sm font-extrabold text-[#0B3A63] focus:border-[#0F4C81] focus:outline-none"
                                                                />
                                                            )}

                                                            {block.type === 'paragraph' && (
                                                                <textarea
                                                                    rows={4}
                                                                    value={block.text}
                                                                    onChange={(e) => updateBlockField(idx, 'text', e.target.value)}
                                                                    placeholder="Write paragraph text..."
                                                                    className="w-full rounded-lg border border-gray-200 px-3 py-2 text-sm font-normal text-gray-800 focus:border-[#0F4C81] focus:outline-none"
                                                                />
                                                            )}

                                                            {block.type === 'image' && (
                                                                <div className="space-y-2">
                                                                    <img
                                                                        src={resolveAssetUrl(block.url)}
                                                                        alt={block.caption || 'Note image'}
                                                                        className="max-h-56 rounded-lg border border-gray-200 bg-gray-50 object-contain"
                                                                    />
                                                                    <div className="flex flex-wrap items-center gap-2">
                                                                        <input
                                                                            type="text"
                                                                            value={block.caption}
                                                                            onChange={(e) => updateBlockField(idx, 'caption', e.target.value)}
                                                                            placeholder="Optional image caption (e.g. Figure 1.2)"
                                                                            className="flex-1 min-w-[180px] rounded-lg border border-gray-200 px-3 py-1.5 text-xs font-medium text-gray-700 focus:border-[#0F4C81] focus:outline-none"
                                                                        />
                                                                        <button
                                                                            type="button"
                                                                            disabled={uploadingImage}
                                                                            onClick={() => triggerImagePicker('replace', idx)}
                                                                            className="rounded-lg border border-[#0F4C81]/30 px-2.5 py-1.5 text-xs font-bold text-[#0F4C81] hover:bg-[#edf4fa] disabled:opacity-50"
                                                                        >
                                                                            Replace image
                                                                        </button>
                                                                    </div>
                                                                </div>
                                                            )}
                                                        </div>

                                                        {/* Insert below bar so items can be placed anywhere */}
                                                        <div className="flex flex-wrap items-center justify-end gap-1.5 px-1 text-[11px] font-bold text-gray-400">
                                                            <span>Insert below:</span>
                                                            <button
                                                                type="button"
                                                                onClick={() => insertTextBlock('heading', idx)}
                                                                className="rounded border border-gray-200 bg-white px-2 py-0.5 text-[#d95314] hover:bg-orange-50"
                                                            >
                                                                + Subtopic
                                                            </button>
                                                            <button
                                                                type="button"
                                                                onClick={() => insertTextBlock('paragraph', idx)}
                                                                className="rounded border border-gray-200 bg-white px-2 py-0.5 text-[#0B3A63] hover:bg-[#edf4fa]"
                                                            >
                                                                + Paragraph
                                                            </button>
                                                            <button
                                                                type="button"
                                                                disabled={uploadingImage}
                                                                onClick={() => triggerImagePicker('after', idx)}
                                                                className="rounded border border-gray-200 bg-white px-2 py-0.5 text-[#0F4C81] hover:bg-[#edf4fa] disabled:opacity-50"
                                                            >
                                                                + Image
                                                            </button>
                                                        </div>
                                                    </div>
                                                ))}

                                                {/* Bottom Append Toolbar */}
                                                <div className="flex flex-wrap items-center gap-2 pt-1">
                                                    <button
                                                        type="button"
                                                        onClick={() => insertTextBlock('heading')}
                                                        className="inline-flex items-center gap-1.5 rounded-lg border border-[#F26522] bg-white px-3 py-2 text-xs font-extrabold text-[#d95314] hover:bg-orange-50"
                                                    >
                                                        <PlusIcon className="h-3.5 w-3.5" />
                                                        Add Subtopic
                                                    </button>
                                                    <button
                                                        type="button"
                                                        onClick={() => insertTextBlock('paragraph')}
                                                        className="inline-flex items-center gap-1.5 rounded-lg border border-[#0B3A63] bg-white px-3 py-2 text-xs font-extrabold text-[#0B3A63] hover:bg-[#edf4fa]"
                                                    >
                                                        <PlusIcon className="h-3.5 w-3.5" />
                                                        Add Paragraph
                                                    </button>
                                                    <button
                                                        type="button"
                                                        disabled={uploadingImage}
                                                        onClick={() => triggerImagePicker('append')}
                                                        className="inline-flex items-center gap-1.5 rounded-lg border border-[#0F4C81] bg-white px-3 py-2 text-xs font-extrabold text-[#0F4C81] hover:bg-[#edf4fa] disabled:opacity-50"
                                                    >
                                                        {uploadingImage
                                                            ? <ArrowPathIcon className="h-3.5 w-3.5 animate-spin" />
                                                            : <PhotoIcon className="h-3.5 w-3.5" />}
                                                        {uploadingImage ? 'Uploading image...' : 'Add Image'}
                                                    </button>
                                                </div>
                                            </div>
                                        )}
                                    </div>
                                )}
                                {noteMode === 'pdf' && (
                                    <label className="block text-sm font-bold text-gray-600">
                                        PDF document <span className="font-normal text-gray-400">(max {UPLOAD_LIMITS_MB.document} MB)</span>
                                        {existingPdfUrl && !pdfFile && (
                                            <span className="mt-1 block text-xs font-semibold text-[#0F4C81]">
                                                A PDF is already attached ({existingFileSize || 'uploaded'}). Choose a file below only if you want to replace it.
                                            </span>
                                        )}
                                        <input
                                            ref={pdfInputRef}
                                            type="file"
                                            accept="application/pdf,.pdf"
                                            onChange={(event) => setPdfFile(event.target.files?.[0] || null)}
                                            className="mt-2 block w-full rounded-xl border border-gray-200 px-3 py-2 font-normal text-gray-700 file:mr-3 file:rounded-lg file:border-0 file:bg-[#edf4fa] file:px-3 file:py-2 file:font-bold file:text-[#0F4C81]"
                                        />
                                        {pdfFile && <span className="mt-1 block font-normal text-gray-500">{pdfFile.name}</span>}
                                    </label>
                                )}
                                <label className="block text-sm font-bold text-gray-600">
                                    Learning objectives <span className="font-normal text-gray-400">(optional, one per line)</span>
                                    <textarea
                                        value={objectivesText}
                                        onChange={(event) => setObjectivesText(event.target.value)}
                                        rows={3}
                                        className="mt-2 w-full rounded-xl border border-gray-200 px-3 py-3 font-normal text-gray-800 focus:border-[#0F4C81] focus:outline-none"
                                    />
                                </label>
                                <label className="flex items-center gap-2 text-sm font-semibold text-gray-600">
                                    <input
                                        type="checkbox"
                                        checked={isPremium}
                                        onChange={(event) => setIsPremium(event.target.checked)}
                                        className="h-4 w-4 accent-[#0F4C81]"
                                    />
                                    Premium note
                                </label>
                                <button
                                    type="submit"
                                    disabled={savingNote || uploadingImage}
                                    className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#0F4C81] px-4 py-3 font-extrabold text-white transition hover:bg-[#0B3A63] disabled:cursor-not-allowed disabled:opacity-50"
                                >
                                    {savingNote ? <ArrowPathIcon className="h-5 w-5 animate-spin" /> : <PlusIcon className="h-5 w-5" />}
                                    {uploadingImage
                                        ? 'Wait for image upload...'
                                        : savingNote
                                            ? 'Saving note...'
                                            : editingNote ? 'Update short note' : 'Add note to chapter'}
                                </button>
                            </form>
                        </div>
                    </section>
                </div>
            )}
        </div>
    );
}
