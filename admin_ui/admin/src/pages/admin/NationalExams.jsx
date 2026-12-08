import { useState, useEffect, useMemo } from 'react';
import api, { resolveAssetUrl } from '../../services/api';
import {
    PlusCircleIcon, ArrowPathIcon, TrashIcon, PencilSquareIcon,
    CheckCircleIcon, ClockIcon, BookOpenIcon, ArrowLeftIcon,
    AcademicCapIcon, ClipboardDocumentCheckIcon, DocumentTextIcon,
    SparklesIcon, CheckIcon, XMarkIcon, EyeIcon,
    ChevronRightIcon, PhotoIcon, InformationCircleIcon,
    ArrowUpIcon, ArrowDownIcon, ArrowDownTrayIcon
} from '@heroicons/react/24/outline';

const GRADE_CONFIG = {
    6: {
        title: 'Grade 6 Regional Examination',
        subtitle: 'Primary Leaving Certificate (Amharic & English)',
        badge: 'አማርኛ & English',
        badgeColor: 'bg-orange-50 text-[#d95314] border-orange-200',
        languageHint: 'Grade 6 exams support both Amharic (አማርኛ) and English. Questions and options can be typed directly in Amharic script.',
        presets: [
            { name: 'Mathematics' },
            { name: 'Environmental Science' },
            { name: 'Social Studies' },
            { name: 'Civics & Ethical Education' },
            { name: 'English' },
            { name: 'Amharic' },
        ]
    },
    8: {
        title: 'Grade 8 Ministry Examination',
        subtitle: 'Middle School Leaving Certificate (English)',
        badge: 'English',
        badgeColor: 'bg-[#edf4fa] text-[#0F4C81] border-[#0F4C81]/25',
        languageHint: 'Grade 8 national exams are prepared in English as the primary medium of instruction.',
        presets: [
            { name: 'Mathematics' },
            { name: 'General Science' },
            { name: 'Social Studies' },
            { name: 'Civics & Ethical Education' },
            { name: 'English' },
            { name: 'Career & Technical Education' },
        ]
    },
    12: {
        title: 'Grade 12 University Entrance (EUEE)',
        subtitle: 'Ethiopian University Entrance Examination (Natural & Social Streams)',
        badge: 'Natural & Social Streams (English)',
        badgeColor: 'bg-[#0B3A63]/10 text-[#0B3A63] border-[#0B3A63]/25',
        languageHint: 'Grade 12 national exams are administered in English, structured by Natural and Social Science streams.',
        presets: [
            { name: 'Mathematics (Natural)', stream: 'NATURAL' },
            { name: 'Physics', stream: 'NATURAL' },
            { name: 'Chemistry', stream: 'NATURAL' },
            { name: 'Biology', stream: 'NATURAL' },
            { name: 'Mathematics (Social)', stream: 'SOCIAL' },
            { name: 'History', stream: 'SOCIAL' },
            { name: 'Geography', stream: 'SOCIAL' },
            { name: 'Economics', stream: 'SOCIAL' },
            { name: 'English', stream: 'COMMON' },
            { name: 'Civics & Ethical Education', stream: 'COMMON' },
            { name: 'Scholastic Aptitude', stream: 'COMMON' },
        ]
    }
};

const filterAndSortSubjects = (subjects, gradeLevel, stream) => {
    const grade = Number(gradeLevel);
    return subjects
        .filter((subject) => {
            if (!subject.gradeLevels?.includes(grade)) return false;
            if (grade !== 12 || !stream || stream === 'ALL') return true;
            if (stream === 'COMMON') return subject.stream === 'COMMON' || !subject.stream;
            return !subject.stream || subject.stream === 'COMMON' || subject.stream === stream;
        })
        .sort((a, b) => a.name.localeCompare(b.name));
};

const DEFAULT_OPTIONS = [
    { text: '', isCorrect: true, imageUrl: '', imageFile: null, imagePreview: '' },
    { text: '', isCorrect: false, imageUrl: '', imageFile: null, imagePreview: '' },
    { text: '', isCorrect: false, imageUrl: '', imageFile: null, imagePreview: '' },
    { text: '', isCorrect: false, imageUrl: '', imageFile: null, imagePreview: '' },
];

export default function AdminNationalExams() {
    const [selectedGrade, setSelectedGrade] = useState(6);
    const [streamFilter, setStreamFilter] = useState('ALL'); // For Grade 12: ALL | NATURAL | SOCIAL | COMMON
    const [subjectFilter, setSubjectFilter] = useState('ALL');

    const [subjects, setSubjects] = useState([]);
    const [exams, setExams] = useState([]);
    const [loading, setLoading] = useState(true);

    // Preview Exam Modal
    const [previewExam, setPreviewExam] = useState(null);
    const [previewQuestions, setPreviewQuestions] = useState([]);
    const [loadingPreview, setLoadingPreview] = useState(false);

    // Target exam for adding/editing questions
    const [targetExamForQuestion, setTargetExamForQuestion] = useState(null);

    // Modals
    const [showSubjectModal, setShowSubjectModal] = useState(false);
    const [showExamModal, setShowExamModal] = useState(false);
    const [showQuestionModal, setShowQuestionModal] = useState(false);
    const [showImportModal, setShowImportModal] = useState(false);
    const [importCsvFile, setImportCsvFile] = useState(null);
    const [importTitle, setImportTitle] = useState('');
    const [importDuration, setImportDuration] = useState(120);
    const [importingCsv, setImportingCsv] = useState(false);
    const [importResult, setImportResult] = useState(null);
    const [importError, setImportError] = useState('');

    // Editing states
    const [editingSubject, setEditingSubject] = useState(null);
    const [editingExam, setEditingExam] = useState(null);
    const [editingQuestion, setEditingQuestion] = useState(null);

    // Form states for Subject
    const [subjectForm, setSubjectForm] = useState({
        name: '',
        gradeLevels: [6],
        stream: '',
    });
    const [subjectModalError, setSubjectModalError] = useState('');

    // Form states for Exam
    const [examForm, setExamForm] = useState({
        subjectId: '',
        title: '',
        year: new Date().getFullYear(),
        gradeLevel: 6,
        stream: '',
        durationMinutes: 120,
        passingScore: 50,
        isPremium: false,
    });
    const [showQuickSubjectForm, setShowQuickSubjectForm] = useState(false);
    const [quickSubjectName, setQuickSubjectName] = useState('');
    const [savingQuickSubject, setSavingQuickSubject] = useState(false);

    // Form states for Question (Multiple Choice A, B, C, D)
    const [questionForm, setQuestionForm] = useState({
        text: '',
        explanation: '',
        resourceUrl: '',
        resourceFile: null,
        resourcePreview: '',
        explanationImageUrl: '',
        explanationImageFile: null,
        explanationImagePreview: '',
        options: [...DEFAULT_OPTIONS.map(o => ({ ...o }))]
    });

    const [submitting, setSubmitting] = useState(false);
    const [subjectNotice, setSubjectNotice] = useState('');

    // Fetch subjects and exams on grade change
    useEffect(() => {
        fetchData();
    }, [selectedGrade]);

    // When previewExam changes, fetch its questions
    useEffect(() => {
        if (previewExam) {
            fetchPreviewQuestions(previewExam.id);
        } else {
            setPreviewQuestions([]);
        }
    }, [previewExam]);

    const fetchData = async () => {
        setLoading(true);
        try {
            const [subsRes, examsRes] = await Promise.all([
                api.get(`/national-exams/admin/subjects?gradeLevel=${selectedGrade}`),
                api.get(`/national-exams/admin/exams?gradeLevel=${selectedGrade}`)
            ]);
            setSubjects(subsRes.data || []);
            setExams(examsRes.data || []);
        } catch (err) {
            console.error('Error fetching national exams data:', err);
        } finally {
            setLoading(false);
        }
    };

    const handleImportCsv = async (event) => {
        event.preventDefault();
        if (!importCsvFile) {
            setImportError('Choose a CSV file to import.');
            return;
        }

        const formData = new FormData();
        formData.append('title', importTitle);
        formData.append('durationMinutes', String(importDuration));
        if (selectedGrade === 12 && streamFilter !== 'ALL') {
            formData.append('stream', streamFilter);
        }
        formData.append('file', importCsvFile);
        setImportingCsv(true);
        setImportError('');
        setImportResult(null);

        const importEndpoint = `${api.defaults.baseURL}/national-exams/import`;
        console.info('[national-exam-import] Starting CSV import', {
            endpoint: importEndpoint,
            filename: importCsvFile.name,
            sizeBytes: importCsvFile.size,
            selectedGrade,
            stream: selectedGrade === 12 ? streamFilter : null,
        });

        try {
            const response = await api.post('/national-exams/import', formData, {
                headers: { 'Content-Type': 'multipart/form-data' },
            });
            const { data } = response;
            console.info('[national-exam-import] Import response', {
                endpoint: importEndpoint,
                status: response.status,
                success: data.success,
                totalRowsProcessed: data.totalRowsProcessed,
                insertedQuestions: data.insertedQuestions,
                exams: (data.exams || (data.exam ? [data.exam] : [])).map(({ year, title }) => ({ year, title })),
                validationErrorCount: data.validationErrors?.length || 0,
            });
            setImportResult(data);
            if (data.success) {
                setShowImportModal(false);
            }
            const importedExams = data.exams || (data.exam ? [data.exam] : []);
            const firstExam = importedExams[0];
            if (firstExam && [6, 8, 12].includes(firstExam.gradeLevel)) {
                if (firstExam.gradeLevel !== selectedGrade) {
                    setSelectedGrade(firstExam.gradeLevel);
                }
                if (firstExam.gradeLevel === 12 && firstExam.stream) {
                    if (firstExam.gradeLevel !== selectedGrade || firstExam.stream !== 'COMMON') {
                        setStreamFilter(firstExam.stream);
                    }
                }
                setSubjectFilter('ALL');
                if (firstExam.gradeLevel === selectedGrade) {
                    await fetchData();
                }
            }
        } catch (requestError) {
            const response = requestError.response?.data;
            console.error('[national-exam-import] Import request failed', {
                endpoint: importEndpoint,
                status: requestError.response?.status || null,
                message: response?.message || response?.detail || requestError.message,
                responseData: typeof response === 'string' ? response.slice(0, 300) : undefined,
            });
            if (response?.totalRowsProcessed !== undefined) {
                setImportResult(response);
            } else {
                const serverMessage = response?.message || response?.detail;
                const status = requestError.response?.status;
                setImportError(
                    serverMessage
                        ? `${serverMessage}${status ? ` (HTTP ${status})` : ''}`
                        : status
                            ? `Could not import this CSV file (HTTP ${status}).`
                            : 'Could not import this CSV file.'
                );
            }
        } finally {
            setImportingCsv(false);
        }
    };

    const fetchPreviewQuestions = async (examId) => {
        setLoadingPreview(true);
        try {
            const res = await api.get(`/national-exams/exams/${examId}/questions`);
            setPreviewQuestions(res.data || []);
        } catch (err) {
            console.error('Error fetching questions:', err);
        } finally {
            setLoadingPreview(false);
        }
    };

    // Filtered exams list by Stream (for Grade 12)
    const filteredExams = useMemo(() => {
        return exams.filter(e => {
            if (subjectFilter !== 'ALL' && e.subjectId !== subjectFilter) return false;
            if (selectedGrade === 12 && streamFilter !== 'ALL') {
                if (streamFilter === 'NATURAL' && e.stream !== 'NATURAL' && e.stream !== 'COMMON') return false;
                if (streamFilter === 'SOCIAL' && e.stream !== 'SOCIAL' && e.stream !== 'COMMON') return false;
                if (streamFilter === 'COMMON' && e.stream !== 'COMMON') return false;
            }
            return true;
        });
    }, [exams, selectedGrade, streamFilter, subjectFilter]);

    const examSubjectOptions = useMemo(() => {
        return filterAndSortSubjects(subjects, examForm.gradeLevel, examForm.stream);
    }, [subjects, examForm.gradeLevel, examForm.stream]);

    const creationSubjectOptions = useMemo(() => {
        const stream = selectedGrade === 12
            ? (streamFilter === 'ALL' ? 'NATURAL' : streamFilter)
            : '';
        return filterAndSortSubjects(subjects, selectedGrade, stream);
    }, [subjects, selectedGrade, streamFilter]);

    // ── Open Modals ──
    const handleOpenCreateSubject = () => {
        setEditingSubject(null);
        setSubjectModalError('');
        setSubjectForm({
            name: '',
            gradeLevels: [selectedGrade],
            stream: selectedGrade === 12
                ? (streamFilter === 'ALL' ? 'NATURAL' : streamFilter)
                : '',
        });
        setShowSubjectModal(true);
    };

    const handleOpenEditSubject = (subject) => {
        setEditingSubject(subject);
        setSubjectModalError('');
        setSubjectForm({
            name: subject.name || '',
            gradeLevels: subject.gradeLevels?.length ? subject.gradeLevels : [selectedGrade],
            stream: selectedGrade === 12 ? (subject.stream || 'COMMON') : '',
        });
    };

    const handleOpenCreateExam = () => {
        setEditingExam(null);
        setShowQuickSubjectForm(false);
        setQuickSubjectName('');
        const stream = selectedGrade === 12
            ? (streamFilter === 'ALL' ? 'NATURAL' : streamFilter)
            : '';
        setExamForm({
            subjectId: '',
            title: '',
            year: new Date().getFullYear(),
            gradeLevel: selectedGrade,
            stream,
            durationMinutes: 120,
            passingScore: 50,
            isPremium: false,
        });
        setShowExamModal(true);
    };

    const handleQuickCreateSubject = async (e) => {
        e?.preventDefault();
        const name = quickSubjectName.trim();
        if (!name) return;

        setSavingQuickSubject(true);
        try {
            const targetGrade = Number(examForm.gradeLevel);
            const response = await api.post('/national-exams/subjects', {
                name,
                gradeLevels: targetGrade === 12 ? [9, 10, 11, 12] : [targetGrade],
                stream: targetGrade === 12 ? examForm.stream : null,
                color: '#0F4C81',
            });
            const createdSubject = response.data;
            await fetchData();
            setExamForm(prev => ({ ...prev, subjectId: createdSubject.id }));
            setQuickSubjectName('');
            setShowQuickSubjectForm(false);
        } catch (err) {
            alert('Error adding subject: ' + (err.response?.data?.message || err.message));
        } finally {
            setSavingQuickSubject(false);
        }
    };

    const handleOpenEditExam = (exam) => {
        setEditingExam(exam);
        setExamForm({
            subjectId: exam.subjectId,
            title: exam.title,
            year: exam.year,
            gradeLevel: exam.gradeLevel,
            stream: exam.stream || '',
            durationMinutes: exam.durationMinutes,
            passingScore: exam.passingScore,
            isPremium: exam.isPremium,
        });
        setShowExamModal(true);
    };

    // Direct Add Question on an Exam
    const handleOpenAddQuestion = (exam) => {
        setTargetExamForQuestion(exam);
        setEditingQuestion(null);
        setQuestionForm({
            text: '',
            explanation: '',
            resourceUrl: '',
            resourceFile: null,
            resourcePreview: '',
            explanationImageUrl: '',
            explanationImageFile: null,
            explanationImagePreview: '',
            options: [
                { text: '', isCorrect: true, imageUrl: '', imageFile: null, imagePreview: '' },
                { text: '', isCorrect: false, imageUrl: '', imageFile: null, imagePreview: '' },
                { text: '', isCorrect: false, imageUrl: '', imageFile: null, imagePreview: '' },
                { text: '', isCorrect: false, imageUrl: '', imageFile: null, imagePreview: '' },
            ]
        });
        setShowQuestionModal(true);
    };

    const handleOpenEditQuestion = (q, exam) => {
        setTargetExamForQuestion(exam || previewExam);
        setEditingQuestion(q);
        const opts = (q.options || []).map(o => ({
            text: o.text || '',
            isCorrect: Boolean(o.isCorrect),
            imageUrl: o.imageUrl || '',
            imageFile: null,
            imagePreview: o.imageUrl || ''
        }));
        while (opts.length < 4) {
            opts.push({ text: '', isCorrect: false, imageUrl: '', imageFile: null, imagePreview: '' });
        }
        setQuestionForm({
            text: q.text || '',
            explanation: q.explanation || '',
            resourceUrl: q.resourceUrl || '',
            resourceFile: null,
            resourcePreview: q.resourceUrl || '',
            explanationImageUrl: q.explanationImageUrl || '',
            explanationImageFile: null,
            explanationImagePreview: q.explanationImageUrl || '',
            options: opts
        });
        setShowQuestionModal(true);
    };

    // ── Save & Delete Subject ──
    const handleSaveSubject = async (e) => {
        e.preventDefault();
        const trimmedName = subjectForm.name.trim();
        if (!trimmedName) {
            setSubjectModalError('Subject name is required.');
            return;
        }
        setSubmitting(true);
        setSubjectModalError('');
        try {
            const defaultGrades = Number(selectedGrade) === 12 ? [9, 10, 11, 12] : [Number(selectedGrade)];
            const mergedGrades = editingSubject?.gradeLevels?.length
                ? Array.from(new Set([...editingSubject.gradeLevels, ...defaultGrades])).sort((a, b) => a - b)
                : defaultGrades;
            const subjectPayload = {
                name: trimmedName,
                gradeLevels: mergedGrades,
                stream: Number(selectedGrade) === 12 ? (subjectForm.stream || 'COMMON') : null,
                color: '#0F4C81',
                icon: null,
            };
            if (editingSubject) {
                await api.put(`/national-exams/admin/subjects/${editingSubject.id}`, subjectPayload);
                setSubjectNotice(`Subject "${trimmedName}" updated.`);
                setEditingSubject(null);
            } else {
                await api.post('/national-exams/subjects', subjectPayload);
                setSubjectNotice(`Subject "${trimmedName}" created for Grade ${selectedGrade}${subjectPayload.stream ? ` (${subjectPayload.stream})` : ''}.`);
            }
            setSubjectForm({
                name: '',
                gradeLevels: [selectedGrade],
                stream: selectedGrade === 12 ? (streamFilter === 'ALL' ? 'NATURAL' : streamFilter) : '',
            });
            await fetchData();
        } catch (err) {
            setSubjectModalError(err.response?.data?.message || err.message || 'Error saving subject');
        } finally {
            setSubmitting(false);
        }
    };

    const handleDeleteSubject = async (subject) => {
        const examCount = subject.exams?.length || 0;
        const msg = examCount > 0
            ? `Delete "${subject.name}"? This will also delete its ${examCount} exam(s) and all their questions.`
            : `Delete subject "${subject.name}"?`;
        if (!window.confirm(msg)) return;
        setSubjectModalError('');
        try {
            await api.delete(`/national-exams/admin/subjects/${subject.id}`);
            if (editingSubject?.id === subject.id) {
                setEditingSubject(null);
                setSubjectForm({
                    name: '',
                    gradeLevels: [selectedGrade],
                    stream: selectedGrade === 12 ? (streamFilter === 'ALL' ? 'NATURAL' : streamFilter) : '',
                });
            }
            if (subjectFilter === subject.id) setSubjectFilter('ALL');
            setSubjectNotice(`Subject "${subject.name}" deleted.`);
            await fetchData();
        } catch (err) {
            setSubjectModalError(err.response?.data?.message || err.message || 'Error deleting subject');
        }
    };

    // ── Save Exam ──
    const handleSaveExam = async (e) => {
        e.preventDefault();
        setSubmitting(true);
        try {
            if (editingExam) {
                await api.put(`/national-exams/admin/exams/${editingExam.id}`, examForm);
            } else {
                await api.post('/national-exams/exams', examForm);
            }
            setShowExamModal(false);
            await fetchData();
        } catch (err) {
            alert('Error saving exam: ' + (err.response?.data?.message || err.message));
        } finally {
            setSubmitting(false);
        }
    };

    const handleDeleteExam = async (id, title) => {
        if (!window.confirm(`Delete exam "${title}" and all its questions?`)) return;
        try {
            await api.delete(`/national-exams/admin/exams/${id}`);
            if (previewExam?.id === id) setPreviewExam(null);
            fetchData();
        } catch (err) {
            alert('Error deleting exam: ' + (err.response?.data?.message || err.message));
        }
    };

    // ── Save Question ──
    const handleSaveQuestion = async (e, keepOpenForNext = false) => {
        if (e) e.preventDefault();
        const validOptions = questionForm.options.filter(o => o.text.trim().length > 0 || o.imageUrl || o.imageFile);
        if (validOptions.length < 2) {
            alert('Please provide at least 2 non-empty options (text or image).');
            return;
        }
        const hasCorrect = questionForm.options.some(o => o.isCorrect && (o.text.trim().length > 0 || o.imageUrl || o.imageFile));
        if (!hasCorrect) {
            alert('Please select one of the valid options as the correct answer (checkmark/radio).');
            return;
        }

        const examToUse = targetExamForQuestion || previewExam;
        if (!examToUse) return;

        setSubmitting(true);
        try {
            const formData = new FormData();
            formData.append('text', questionForm.text || '');
            formData.append('type', 'SINGLE_CHOICE');
            formData.append('explanation', questionForm.explanation || '');

            if (questionForm.resourceFile) {
                formData.append('questionImage', questionForm.resourceFile);
            } else if (questionForm.resourceUrl) {
                formData.append('resourceUrl', questionForm.resourceUrl);
            }

            if (questionForm.explanationImageFile) {
                formData.append('explanationImage', questionForm.explanationImageFile);
            } else if (questionForm.explanationImageUrl) {
                formData.append('explanationImageUrl', questionForm.explanationImageUrl);
            }

            const optionsPayload = validOptions.map((opt, idx) => {
                if (opt.imageFile) {
                    formData.append(`optionImage_${idx}`, opt.imageFile);
                }
                return {
                    text: opt.text || '',
                    isCorrect: Boolean(opt.isCorrect),
                    imageUrl: opt.imageUrl || null
                };
            });
            formData.append('options', JSON.stringify(optionsPayload));

            if (editingQuestion) {
                await api.put(`/national-exams/admin/questions/${editingQuestion.id}`, formData, {
                    headers: { 'Content-Type': 'multipart/form-data' }
                });
            } else {
                await api.post(`/national-exams/exams/${examToUse.id}/questions`, formData, {
                    headers: { 'Content-Type': 'multipart/form-data' }
                });
            }

            // Update questions list if preview is open
            if (previewExam?.id === examToUse.id) {
                fetchPreviewQuestions(examToUse.id);
            }

            // Update count on the exam card
            setExams(prev => prev.map(ex => ex.id === examToUse.id
                ? { ...ex, _count: { ...ex._count, questions: (ex._count?.questions || 0) + (editingQuestion ? 0 : 1) } }
                : ex
            ));

            if (keepOpenForNext) {
                setQuestionForm({
                    text: '',
                    explanation: '',
                    resourceUrl: '',
                    resourceFile: null,
                    resourcePreview: '',
                    explanationImageUrl: '',
                    explanationImageFile: null,
                    explanationImagePreview: '',
                    options: [
                        { text: '', isCorrect: true, imageUrl: '', imageFile: null, imagePreview: '' },
                        { text: '', isCorrect: false, imageUrl: '', imageFile: null, imagePreview: '' },
                        { text: '', isCorrect: false, imageUrl: '', imageFile: null, imagePreview: '' },
                        { text: '', isCorrect: false, imageUrl: '', imageFile: null, imagePreview: '' },
                    ]
                });
                setEditingQuestion(null);
            } else {
                setShowQuestionModal(false);
            }
        } catch (err) {
            alert('Error saving question: ' + (err.response?.data?.message || err.message));
        } finally {
            setSubmitting(false);
        }
    };

    const handleDeleteQuestion = async (qId) => {
        if (!window.confirm('Delete this question?')) return;
        try {
            await api.delete(`/national-exams/admin/questions/${qId}`);
            if (previewExam) {
                fetchPreviewQuestions(previewExam.id);
                setExams(prev => prev.map(ex => ex.id === previewExam.id
                    ? { ...ex, _count: { ...ex._count, questions: Math.max(0, (ex._count?.questions || 1) - 1) } }
                    : ex
                ));
            }
        } catch (err) {
            alert('Error deleting question: ' + (err.response?.data?.message || err.message));
        }
    };

    const handleMoveQuestion = async (index, direction) => {
        if (!previewExam) return;
        const targetIndex = index + direction;
        if (targetIndex < 0 || targetIndex >= previewQuestions.length) return;

        const nextQuestions = [...previewQuestions];
        const [moved] = nextQuestions.splice(index, 1);
        nextQuestions.splice(targetIndex, 0, moved);
        setPreviewQuestions(nextQuestions);

        try {
            const { data } = await api.patch(`/national-exams/admin/exams/${previewExam.id}/questions/reorder`, {
                questionIds: nextQuestions.map((q) => q.id),
            });
            setPreviewQuestions(data);
        } catch (err) {
            alert('Error reordering questions: ' + (err.response?.data?.message || err.message));
            fetchPreviewQuestions(previewExam.id);
        }
    };

    const handleDownloadCsvTemplate = () => {
        const sampleSubject = creationSubjectOptions[0]?.name || (selectedGrade === 12 ? 'Physics' : 'Mathematics');
        const safeSubjectCell = sampleSubject.includes(',') ? `"${sampleSubject}"` : sampleSubject;
        const headers = 'year,subject,grade,question_text,option_a,option_b,option_c,option_d,correct_answer,explanation,image_url';
        const sampleRow = `2020,${safeSubjectCell},${selectedGrade},"Sample question text (replace this row)",Choice A,Choice B,Choice C,Choice D,A,Optional step-by-step explanation,`;
        const csvContent = `\uFEFF${headers}\n${sampleRow}\n`;

        const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
        const url = window.URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.setAttribute('download', `kuta-exam-template-grade-${selectedGrade}.csv`);
        document.body.appendChild(link);
        link.click();
        link.remove();
        window.URL.revokeObjectURL(url);
    };

    const handleApplyPreset = (preset) => {
        setSubjectModalError('');
        setSubjectForm(prev => ({
            ...prev,
            name: preset.name,
            stream: selectedGrade === 12 ? (preset.stream || prev.stream || 'COMMON') : '',
        }));
    };

    const config = GRADE_CONFIG[selectedGrade];

    return (
        <div className="p-8 max-w-7xl mx-auto space-y-6">
            {/* ── Top Header ── */}
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 bg-white p-6 rounded-2xl border border-gray-200 shadow-sm">
                <div>
                    <div className="flex items-center gap-3">
                        <div className="w-12 h-12 bg-[#0F4C81] text-white rounded-xl flex items-center justify-center text-2xl shadow-sm">
                            <ClipboardDocumentCheckIcon className="w-7 h-7" />
                        </div>
                        <div>
                            <h1 className="text-2xl font-black text-[#0B3A63] tracking-tight">National Exams</h1>
                            <p className="text-xs font-bold text-gray-400 mt-0.5">
                                Add & Preview Official National Exams for Grades 6, 8, and 12
                            </p>
                        </div>
                    </div>
                </div>

                <div className="flex items-center gap-3">
                    <button
                        onClick={fetchData}
                        disabled={loading}
                        className="px-4 py-2.5 bg-gray-50 border border-gray-200 text-gray-700 font-bold text-xs rounded-xl hover:bg-gray-100 flex items-center gap-2 transition"
                    >
                        <ArrowPathIcon className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
                        Refresh
                    </button>
                </div>
            </div>

            {/* ── Grade Selection Tabs (Grade 6, Grade 8, Grade 12) ── */}
            <div className="bg-white rounded-2xl border border-gray-200 p-2 shadow-xs">
                <div className="grid grid-cols-1 md:grid-cols-3 gap-2">
                    {[6, 8, 12].map(grade => {
                        const isSelected = selectedGrade === grade;
                        const cfg = GRADE_CONFIG[grade];

                        return (
                            <button
                                key={grade}
                                type="button"
                                onClick={() => {
                                    setSelectedGrade(grade);
                                    setStreamFilter(grade === 12 ? 'NATURAL' : 'ALL');
                                    setSubjectFilter('ALL');
                                }}
                                className={`text-left p-4 rounded-xl border transition-all relative ${
                                    isSelected
                                        ? 'bg-[#0F4C81] text-white border-[#0F4C81] shadow-md'
                                        : 'bg-gray-50/60 text-gray-600 border-gray-200/80 hover:bg-gray-100/70 hover:border-gray-300'
                                }`}
                            >
                                <div className="flex items-center justify-between mb-1">
                                    <span className={`text-[11px] font-black uppercase px-2.5 py-0.5 rounded-full border ${
                                        isSelected ? 'bg-white/20 text-white border-white/30' : cfg.badgeColor
                                    }`}>
                                        {cfg.badge}
                                    </span>
                                    <span className={`text-xs font-black px-2 py-0.5 rounded-md ${
                                        isSelected ? 'bg-white/10 text-white' : 'bg-gray-200 text-gray-700'
                                    }`}>
                                        Grade {grade}
                                    </span>
                                </div>
                                <h3 className={`text-lg font-black leading-tight mt-1 ${isSelected ? 'text-white' : 'text-[#0B3A63]'}`}>
                                    {cfg.title}
                                </h3>
                                <p className={`text-[11px] font-bold mt-1 line-clamp-1 ${isSelected ? 'text-blue-100' : 'text-gray-400'}`}>
                                    {cfg.subtitle}
                                </p>
                            </button>
                        );
                    })}
                </div>
            </div>

            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-white p-3 rounded-xl border border-gray-200">
                <div className="flex flex-wrap items-center gap-2">
                    {selectedGrade === 12 && (
                        <>
                            <span className="text-xs font-black text-gray-500 uppercase tracking-wider">Select Stream:</span>
                            {['NATURAL', 'SOCIAL', 'COMMON'].map(stream => (
                                <button
                                    key={stream}
                                    type="button"
                                    onClick={() => {
                                        setStreamFilter(stream);
                                        setSubjectFilter('ALL');
                                    }}
                                    className={`px-3 py-1.5 rounded-lg text-xs font-black transition ${
                                        streamFilter === stream
                                            ? 'bg-[#0F4C81] text-white shadow-xs'
                                            : 'bg-gray-100 text-gray-600 hover:bg-gray-200'
                                    }`}
                                >
                                    {stream === 'NATURAL' ? 'Natural Science' : stream === 'SOCIAL' ? 'Social Science' : 'Common'}
                                </button>
                            ))}
                        </>
                    )}
                    <label className="flex items-center gap-2 text-xs font-black text-gray-500">
                        Filter Subject:
                        <select
                            value={subjectFilter}
                            onChange={(e) => setSubjectFilter(e.target.value)}
                            className="px-3 py-2 rounded-lg border border-gray-200 bg-white text-gray-700 font-bold focus:border-[#0F4C81] focus:outline-none"
                        >
                            <option value="ALL">All Subjects</option>
                            {creationSubjectOptions.map(subject => (
                                <option key={subject.id} value={subject.id}>{subject.name}</option>
                            ))}
                        </select>
                    </label>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                    <button
                        type="button"
                        onClick={handleOpenCreateSubject}
                        className="px-4 py-2.5 bg-white border border-[#0B3A63] text-[#0B3A63] font-black text-xs rounded-xl flex items-center justify-center gap-2 transition hover:bg-[#edf4fa]"
                    >
                        <BookOpenIcon className="w-4 h-4" />
                        Create Subject
                    </button>
                    <button
                        type="button"
                        onClick={() => {
                            setImportError('');
                            setImportResult(null);
                            setShowImportModal(true);
                        }}
                        className="px-4 py-2.5 bg-white border border-[#0F4C81] text-[#0F4C81] font-black text-xs rounded-xl flex items-center justify-center gap-2 transition hover:bg-[#edf4fa]"
                    >
                        <DocumentTextIcon className="w-4 h-4" />
                        Import CSV
                    </button>
                    <button
                        onClick={handleOpenCreateExam}
                        className="px-5 py-2.5 bg-[#F26522] hover:bg-[#d95314] text-white font-black text-xs rounded-xl flex items-center justify-center gap-2 transition shadow-md shadow-orange-500/20"
                    >
                        <PlusCircleIcon className="w-4 h-4" />
                        Create National Exam
                    </button>
                </div>
            </div>

            {subjectNotice && (
                <div className="bg-[#edf4fa] border border-[#0F4C81]/25 text-[#0B3A63] px-4 py-3 rounded-xl flex items-center justify-between gap-3 text-xs font-bold">
                    <div className="flex items-center gap-2">
                        <CheckCircleIcon className="w-4 h-4 text-[#0F4C81] shrink-0" />
                        <span>{subjectNotice}</span>
                    </div>
                    <button
                        type="button"
                        onClick={() => setSubjectNotice('')}
                        className="text-[#0F4C81] hover:text-[#0B3A63] p-0.5"
                    >
                        <XMarkIcon className="w-4 h-4" />
                    </button>
                </div>
            )}

            {/* ── Language Guidelines Banner ── */}
            <div className="bg-gradient-to-r from-[#edf4fa] to-orange-50/70 p-4 rounded-2xl border border-[#0F4C81]/15 flex items-start gap-3">
                <InformationCircleIcon className="w-5 h-5 text-[#0F4C81] shrink-0 mt-0.5" />
                <div className="text-xs font-bold text-gray-700 leading-relaxed">
                    <span className="font-extrabold text-[#0B3A63]">Language & Instructions: </span>
                    {config.languageHint}
                    {selectedGrade === 6 && (
                        <span className="ml-1 text-[#F26522] font-black">
                            (ጥያቄዎችንና አማራጮችን በአማርኛ ወይም በእንግሊዝኛ መጻፍ ይችላሉ።)
                        </span>
                    )}
                </div>
            </div>

            {/* ── Stream Filter for Grade 12 ── */}
            {/* ── National Exams List ── */}
            {loading ? (
                <div className="bg-white rounded-2xl p-16 text-center border border-gray-200">
                    <ArrowPathIcon className="w-10 h-10 text-[#0F4C81] animate-spin mx-auto mb-3" />
                    <p className="font-extrabold text-gray-400 text-base">Loading Grade {selectedGrade} National Exams...</p>
                </div>
            ) : filteredExams.length === 0 ? (
                <div className="bg-white rounded-2xl p-16 text-center border border-dashed border-gray-300">
                    <AcademicCapIcon className="w-16 h-16 text-gray-300 mx-auto mb-3" />
                    <h3 className="text-lg font-black text-[#0B3A63] mb-1">No National Exams Created Yet</h3>
                    <p className="text-xs font-bold text-gray-400 max-w-md mx-auto mb-6">
                        {creationSubjectOptions.length === 0
                            ? `Create the exam now and add its subject from the subject selector.`
                            : `Create your first national exam paper to begin inserting multiple-choice questions.`}
                    </p>
                    <button
                        onClick={handleOpenCreateExam}
                        className="px-5 py-3 bg-[#F26522] text-white font-black text-xs rounded-xl inline-flex items-center gap-2 hover:bg-orange-600 transition shadow-md shadow-orange-500/20"
                    >
                        <PlusCircleIcon className="w-4 h-4" />
                        Create National Exam
                    </button>
                </div>
            ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
                    {filteredExams.map(exam => (
                        <div
                            key={exam.id}
                            className="bg-white rounded-2xl border border-gray-200 shadow-sm hover:shadow-md transition flex flex-col justify-between overflow-hidden"
                        >
                            <div className="p-5">
                                {/* Card Header: Subject & Year */}
                                <div className="flex items-center justify-between gap-2 mb-3">
                                    <div className="flex items-center gap-2">
                                        <span className="text-xs font-black px-2 py-0.5 rounded-md bg-[#0F4C81] text-white">
                                            {exam.subject?.name}
                                        </span>
                                    </div>
                                    <span className="bg-gray-100 text-gray-700 font-black text-xs px-2.5 py-0.5 rounded-full border border-gray-200">
                                        Year {exam.year}
                                    </span>
                                </div>

                                {/* Exam Title */}
                                <h3 className="font-black text-[#0B3A63] text-base leading-snug mb-2">
                                    {exam.title}
                                </h3>

                                {/* Badges / Stats */}
                                <div className="flex flex-wrap items-center gap-2 text-xs font-bold text-gray-500 mb-2">
                                    <span className="bg-[#edf4fa] text-[#0F4C81] font-extrabold px-2 py-0.5 rounded flex items-center gap-1">
                                        <DocumentTextIcon className="w-3.5 h-3.5" />
                                        {exam._count?.questions || 0} Questions
                                    </span>
                                    <span className="bg-gray-50 text-gray-600 px-2 py-0.5 rounded flex items-center gap-1">
                                        <ClockIcon className="w-3.5 h-3.5" />
                                        {exam.durationMinutes} min
                                    </span>
                                    {exam.stream && (
                                        <span className="bg-orange-50 text-[#d95314] border border-orange-200 px-2 py-0.5 rounded font-black">
                                            {exam.stream}
                                        </span>
                                    )}
                                </div>
                            </div>

                            {/* Card Footer Actions: Preview, Add Question, Edit, Delete */}
                            <div className="bg-gray-50 px-5 py-3 border-t border-gray-100 flex items-center justify-between gap-2">
                                <div className="flex items-center gap-2">
                                    {/* Preview Button */}
                                    <button
                                        onClick={() => setPreviewExam(exam)}
                                        className="px-3.5 py-1.5 bg-[#0F4C81] hover:bg-[#0B3A63] text-white font-extrabold text-xs rounded-xl flex items-center gap-1.5 transition shadow-xs"
                                        title="Preview the full exam paper"
                                    >
                                        <EyeIcon className="w-4 h-4" />
                                        <span>Preview</span>
                                    </button>

                                    {/* Quick Add Question Button */}
                                    <button
                                        onClick={() => handleOpenAddQuestion(exam)}
                                        className="px-3 py-1.5 bg-orange-50 hover:bg-orange-100 text-[#F26522] border border-orange-200 font-extrabold text-xs rounded-xl flex items-center gap-1 transition"
                                        title="Add a question to this exam"
                                    >
                                        <PlusCircleIcon className="w-4 h-4" />
                                        <span>+ Question</span>
                                    </button>
                                </div>

                                <div className="flex items-center gap-1">
                                    <button
                                        onClick={() => handleOpenEditExam(exam)}
                                        className="p-1.5 text-gray-400 hover:text-[#0F4C81] hover:bg-white rounded-lg transition"
                                        title="Edit Exam Info"
                                    >
                                        <PencilSquareIcon className="w-4 h-4" />
                                    </button>
                                    <button
                                        onClick={() => handleDeleteExam(exam.id, exam.title)}
                                        className="p-1.5 text-gray-400 hover:text-red-600 hover:bg-white rounded-lg transition"
                                        title="Delete Exam"
                                    >
                                        <TrashIcon className="w-4 h-4" />
                                    </button>
                                </div>
                            </div>
                        </div>
                    ))}
                </div>
            )}

            {/* ══════════════════════════════════════════════════════════════════
                MODAL: FULL EXAM PREVIEW (See what the complete exam looks like)
               ══════════════════════════════════════════════════════════════════ */}
            {previewExam && (
                <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4">
                    <div className="bg-white rounded-2xl w-full max-w-3xl max-h-[90vh] flex flex-col shadow-2xl overflow-hidden animate-in fade-in zoom-in-95 duration-150">
                        {/* Header */}
                        <div className="flex items-center justify-between px-6 py-4 border-b border-gray-200 bg-gray-50 shrink-0">
                            <div className="flex items-center gap-3">
                                <div>
                                    <div className="flex items-center gap-2">
                                        <h2 className="text-lg font-black text-[#0B3A63] leading-tight">
                                            {previewExam.title}
                                        </h2>
                                        <span className="bg-gray-200 text-gray-700 text-[11px] font-black px-2 py-0.5 rounded">
                                            {previewExam.year}
                                        </span>
                                    </div>
                                    <p className="text-xs font-bold text-gray-400 mt-0.5">
                                        {previewExam.subject?.name} · Grade {previewExam.gradeLevel} · {previewExam.durationMinutes} Mins · Passing: {previewExam.passingScore}%
                                    </p>
                                </div>
                            </div>

                            <div className="flex items-center gap-2">
                                <button
                                    onClick={() => handleOpenAddQuestion(previewExam)}
                                    className="px-3.5 py-2 bg-[#F26522] hover:bg-orange-600 text-white font-black text-xs rounded-xl flex items-center gap-1.5 transition shadow-xs"
                                >
                                    <PlusCircleIcon className="w-4 h-4" />
                                    + Add Question
                                </button>
                                <button
                                    onClick={() => setPreviewExam(null)}
                                    className="p-2 text-gray-400 hover:text-gray-600 hover:bg-gray-200 rounded-xl transition"
                                >
                                    <XMarkIcon className="w-5 h-5" />
                                </button>
                            </div>
                        </div>

                        {/* Questions Paper View */}
                        <div className="p-6 overflow-y-auto space-y-4 flex-1">
                            {loadingPreview ? (
                                <div className="py-16 text-center">
                                    <ArrowPathIcon className="w-8 h-8 text-[#0F4C81] animate-spin mx-auto mb-2" />
                                    <p className="font-extrabold text-gray-400 text-xs">Loading exam questions...</p>
                                </div>
                            ) : previewQuestions.length === 0 ? (
                                <div className="py-16 text-center border border-dashed border-gray-300 rounded-2xl p-6">
                                    <DocumentTextIcon className="w-12 h-12 text-gray-300 mx-auto mb-2" />
                                    <h4 className="font-black text-[#0B3A63] text-base mb-1">No Questions In This Exam</h4>
                                    <p className="text-xs font-bold text-gray-400 mb-4">
                                        Add multiple-choice questions to see the preview.
                                    </p>
                                    <button
                                        onClick={() => handleOpenAddQuestion(previewExam)}
                                        className="px-4 py-2 bg-[#0F4C81] text-white font-extrabold text-xs rounded-xl hover:bg-[#0B3A63] transition"
                                    >
                                        + Add First Question
                                    </button>
                                </div>
                            ) : (
                                previewQuestions.map((q, idx) => (
                                    <div
                                        key={q.id}
                                        className="bg-gray-50/70 border border-gray-200 rounded-xl p-4.5 space-y-3"
                                    >
                                        <div className="flex items-start justify-between gap-3">
                                            <div className="flex items-center gap-2.5">
                                                <span className="w-7 h-7 bg-[#0F4C81] text-white rounded-lg flex items-center justify-center font-black text-xs shrink-0">
                                                    {idx + 1}
                                                </span>
                                                <span className="text-[10px] font-black uppercase tracking-wider text-gray-500 bg-white border border-gray-200 px-2 py-0.5 rounded">
                                                    Multiple Choice
                                                </span>
                                            </div>

                                            <div className="flex items-center gap-1">
                                                <button
                                                    type="button"
                                                    disabled={idx === 0}
                                                    onClick={() => handleMoveQuestion(idx, -1)}
                                                    className="p-1.5 text-gray-400 hover:text-[#0F4C81] hover:bg-white rounded-lg transition disabled:opacity-30"
                                                    title="Move Question Up"
                                                >
                                                    <ArrowUpIcon className="w-4 h-4" />
                                                </button>
                                                <button
                                                    type="button"
                                                    disabled={idx === previewQuestions.length - 1}
                                                    onClick={() => handleMoveQuestion(idx, 1)}
                                                    className="p-1.5 text-gray-400 hover:text-[#0F4C81] hover:bg-white rounded-lg transition disabled:opacity-30"
                                                    title="Move Question Down"
                                                >
                                                    <ArrowDownIcon className="w-4 h-4" />
                                                </button>
                                                <button
                                                    onClick={() => handleOpenEditQuestion(q, previewExam)}
                                                    className="p-1.5 text-gray-400 hover:text-[#0F4C81] hover:bg-white rounded-lg transition"
                                                    title="Edit Question"
                                                >
                                                    <PencilSquareIcon className="w-4 h-4" />
                                                </button>
                                                <button
                                                    onClick={() => handleDeleteQuestion(q.id)}
                                                    className="p-1.5 text-gray-400 hover:text-red-600 hover:bg-white rounded-lg transition"
                                                    title="Delete Question"
                                                >
                                                    <TrashIcon className="w-4 h-4" />
                                                </button>
                                            </div>
                                        </div>

                                        {/* Question Text */}
                                        <p className="text-gray-900 font-bold text-sm whitespace-pre-wrap leading-relaxed pl-9">
                                            {q.text}
                                        </p>

                                        {/* Question Image / Diagram */}
                                        {q.resourceUrl && (
                                            <div className="pl-9">
                                                <img
                                                    src={resolveAssetUrl(q.resourceUrl)}
                                                    alt="Question Diagram"
                                                    className="max-h-48 rounded-xl border border-gray-200 bg-white p-1.5 object-contain shadow-xs"
                                                    onError={(e) => { e.target.style.display = 'none'; }}
                                                />
                                            </div>
                                        )}

                                        {/* Options Grid */}
                                        <div className="grid grid-cols-1 md:grid-cols-2 gap-2 pl-9">
                                            {(q.options || []).map((opt, optIdx) => {
                                                const letter = String.fromCharCode(65 + optIdx);
                                                return (
                                                    <div
                                                        key={opt.id || optIdx}
                                                        className={`flex items-center gap-2 p-2 rounded-lg border text-xs font-bold ${
                                                            opt.isCorrect
                                                                ? 'bg-[#edf4fa] border-[#0F4C81] text-[#0B3A63] font-extrabold'
                                                                : 'bg-white border-gray-200 text-gray-700'
                                                        }`}
                                                    >
                                                        <span className={`w-5 h-5 rounded flex items-center justify-center font-black text-[10px] shrink-0 ${
                                                            opt.isCorrect ? 'bg-[#0F4C81] text-white' : 'bg-gray-100 text-gray-500'
                                                        }`}>
                                                            {letter}
                                                        </span>
                                                        <div className="flex-1 flex items-center gap-2 min-w-0">
                                                            {opt.imageUrl && (
                                                                <img
                                                                    src={resolveAssetUrl(opt.imageUrl)}
                                                                    alt={letter}
                                                                    className="w-8 h-8 rounded object-cover border border-gray-200 shrink-0"
                                                                />
                                                            )}
                                                            <span className="truncate">{opt.text}</span>
                                                        </div>
                                                        {opt.isCorrect && (
                                                            <CheckIcon className="w-4 h-4 text-[#0F4C81] shrink-0 stroke-[3]" />
                                                        )}
                                                    </div>
                                                );
                                            })}
                                        </div>

                                        {/* Explanation */}
                                        {(q.explanation || q.explanationImageUrl) && (
                                            <div className="pl-9 pt-1 space-y-2">
                                                {q.explanation && (
                                                    <p className="text-[11px] text-[#1a2736] bg-orange-50 border border-orange-200 p-2.5 rounded-lg font-medium">
                                                        <span className="font-bold text-[#d95314] mr-1">💡 Solution:</span>
                                                        {q.explanation}
                                                    </p>
                                                )}
                                                {q.explanationImageUrl && (
                                                    <img
                                                        src={resolveAssetUrl(q.explanationImageUrl)}
                                                        alt="Solution Diagram"
                                                        className="max-h-40 rounded-lg border border-orange-200 bg-white p-1.5 object-contain"
                                                    />
                                                )}
                                            </div>
                                        )}
                                    </div>
                                ))
                            )}
                        </div>

                        {/* Footer */}
                        <div className="px-6 py-3 bg-gray-50 border-t border-gray-200 flex items-center justify-between shrink-0">
                            <span className="text-xs font-extrabold text-gray-500">
                                Total: {previewQuestions.length} Questions
                            </span>
                            <button
                                onClick={() => setPreviewExam(null)}
                                className="px-4 py-1.5 bg-gray-200 hover:bg-gray-300 text-gray-700 font-extrabold text-xs rounded-xl transition"
                            >
                                Close Preview
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {/* ══════════════════════════════════════════════════════════════════
                MODAL: CREATE / MANAGE SUBJECTS
               ══════════════════════════════════════════════════════════════════ */}
            {showSubjectModal && (
                <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4">
                    <div className="bg-white rounded-2xl w-full max-w-lg max-h-[90vh] flex flex-col shadow-2xl overflow-hidden">
                        <div className="flex items-center justify-between px-6 py-4 border-b border-gray-200 shrink-0">
                            <div>
                                <h2 className="text-lg font-black text-[#0B3A63]">
                                    {editingSubject ? 'Edit Subject' : `Manage Subjects (Grade ${selectedGrade})`}
                                </h2>
                                <p className="text-[11px] font-bold text-gray-400">
                                    Create, rename, or remove subjects used in Filter Subject, Exams, and CSV Import
                                </p>
                            </div>
                            <button onClick={() => setShowSubjectModal(false)} className="p-1 text-gray-400 hover:text-gray-600">
                                <XMarkIcon className="w-5 h-5" />
                            </button>
                        </div>

                        <div className="p-6 overflow-y-auto space-y-5 flex-1">
                            {subjectModalError && (
                                <div role="alert" className="rounded-xl border border-orange-300 bg-orange-50 px-3 py-2 text-xs font-bold text-[#d95314]">
                                    {subjectModalError}
                                </div>
                            )}

                            {/* Quick Presets filtered by current grade & stream */}
                            {!editingSubject && (
                                <div>
                                    <p className="text-[11px] font-black text-gray-400 uppercase tracking-wider mb-2">
                                        Quick Presets for Grade {selectedGrade}{selectedGrade === 12 ? ` (${subjectForm.stream || 'NATURAL'})` : ''}:
                                    </p>
                                    <div className="flex flex-wrap gap-1.5">
                                        {config.presets
                                            .filter((p) => selectedGrade !== 12 || !subjectForm.stream || p.stream === subjectForm.stream)
                                            .map((p) => {
                                                const alreadyExists = creationSubjectOptions.some(
                                                    (s) => s.name.trim().toLowerCase() === p.name.trim().toLowerCase()
                                                );
                                                return (
                                                    <button
                                                        key={p.name}
                                                        type="button"
                                                        disabled={alreadyExists}
                                                        onClick={() => handleApplyPreset(p)}
                                                        className={`px-2.5 py-1 text-xs font-bold rounded-lg border transition ${
                                                            alreadyExists
                                                                ? 'bg-[#edf4fa] border-[#0F4C81]/20 text-[#0F4C81]/60 cursor-not-allowed'
                                                                : 'bg-gray-100 hover:bg-[#edf4fa] hover:text-[#0F4C81] text-gray-700 border-gray-200'
                                                        }`}
                                                    >
                                                        {p.name}{alreadyExists ? ' (Added)' : ''}
                                                    </button>
                                                );
                                            })}
                                    </div>
                                </div>
                            )}

                            <form onSubmit={handleSaveSubject} className="space-y-3">
                                <div className={`grid gap-3 ${selectedGrade === 12 ? 'sm:grid-cols-2' : 'grid-cols-1'}`}>
                                    <div>
                                        <label className="block text-xs font-extrabold text-gray-700 mb-1">Subject Name</label>
                                        <input
                                            type="text"
                                            required
                                            value={subjectForm.name}
                                            onChange={(e) => setSubjectForm({ ...subjectForm, name: e.target.value })}
                                            placeholder={selectedGrade === 6 ? 'e.g. Mathematics' : 'e.g. General Science'}
                                            className="w-full px-3.5 py-2.5 rounded-xl border border-gray-300 text-sm font-bold focus:border-[#0F4C81] focus:outline-none"
                                        />
                                    </div>

                                    {selectedGrade === 12 && (
                                        <div>
                                            <label className="block text-xs font-extrabold text-gray-700 mb-1">Stream (Grade 12)</label>
                                            <select
                                                value={subjectForm.stream || 'NATURAL'}
                                                onChange={(e) => setSubjectForm({ ...subjectForm, stream: e.target.value })}
                                                className="w-full px-3 py-2.5 rounded-xl border border-gray-300 text-sm font-bold focus:border-[#0F4C81] focus:outline-none bg-white"
                                            >
                                                <option value="NATURAL">Natural Science</option>
                                                <option value="SOCIAL">Social Science</option>
                                                <option value="COMMON">Common (Both Streams)</option>
                                            </select>
                                        </div>
                                    )}
                                </div>

                                <div className="flex items-center justify-end gap-2 pt-1">
                                    {editingSubject && (
                                        <button
                                            type="button"
                                            onClick={() => {
                                                setEditingSubject(null);
                                                setSubjectModalError('');
                                                setSubjectForm({
                                                    name: '',
                                                    gradeLevels: [selectedGrade],
                                                    stream: selectedGrade === 12 ? (streamFilter === 'ALL' ? 'NATURAL' : streamFilter) : '',
                                                });
                                            }}
                                            className="px-4 py-2 text-xs font-bold text-gray-500 hover:bg-gray-100 rounded-xl"
                                        >
                                            Cancel Edit
                                        </button>
                                    )}
                                    <button
                                        type="submit"
                                        disabled={submitting}
                                        className="px-5 py-2 bg-[#0F4C81] text-white font-extrabold text-xs rounded-xl hover:bg-[#0B3A63] transition disabled:opacity-50"
                                    >
                                        {submitting ? 'Saving...' : editingSubject ? 'Update Subject' : 'Save Subject'}
                                    </button>
                                </div>
                            </form>

                            {/* Existing Subjects List (exact match with dropdowns) */}
                            <div className="border-t border-gray-200 pt-4">
                                <p className="text-[11px] font-black text-gray-400 uppercase tracking-wider mb-2">
                                    Existing Subjects ({creationSubjectOptions.length})
                                </p>
                                {creationSubjectOptions.length === 0 ? (
                                    <p className="text-xs font-semibold text-gray-400 py-3 text-center bg-gray-50 rounded-xl border border-dashed border-gray-200">
                                        No subjects configured for this grade{selectedGrade === 12 ? ' and stream' : ''} yet.
                                    </p>
                                ) : (
                                    <div className="divide-y divide-gray-100 border border-gray-200 rounded-xl overflow-hidden">
                                        {creationSubjectOptions.map((sub) => (
                                            <div key={sub.id} className="flex items-center justify-between px-3.5 py-2.5 bg-white hover:bg-gray-50 text-xs">
                                                <div className="flex items-center gap-2 min-w-0">
                                                    <span className="font-extrabold text-[#0B3A63] truncate">{sub.name}</span>
                                                    {selectedGrade === 12 && sub.stream && (
                                                        <span className="px-2 py-0.5 rounded bg-orange-50 text-[#d95314] border border-orange-200 text-[10px] font-black shrink-0">
                                                            {sub.stream}
                                                        </span>
                                                    )}
                                                </div>
                                                <div className="flex items-center gap-1 shrink-0">
                                                    <button
                                                        type="button"
                                                        onClick={() => handleOpenEditSubject(sub)}
                                                        title="Rename or update stream"
                                                        className="p-1.5 text-gray-400 hover:text-[#0F4C81] hover:bg-[#edf4fa] rounded-lg transition"
                                                    >
                                                        <PencilSquareIcon className="w-4 h-4" />
                                                    </button>
                                                    <button
                                                        type="button"
                                                        onClick={() => handleDeleteSubject(sub)}
                                                        title="Delete subject"
                                                        className="p-1.5 text-gray-400 hover:text-red-600 hover:bg-red-50 rounded-lg transition"
                                                    >
                                                        <TrashIcon className="w-4 h-4" />
                                                    </button>
                                                </div>
                                            </div>
                                        ))}
                                    </div>
                                )}
                            </div>
                        </div>

                        <div className="px-6 py-3 bg-gray-50 border-t border-gray-200 flex justify-end shrink-0">
                            <button
                                type="button"
                                onClick={() => setShowSubjectModal(false)}
                                className="px-4 py-1.5 bg-gray-200 hover:bg-gray-300 text-gray-700 font-extrabold text-xs rounded-xl transition"
                            >
                                Done
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {/* ══════════════════════════════════════════════════════════════════
                MODAL: CREATE / EDIT NATIONAL EXAM
               ══════════════════════════════════════════════════════════════════ */}
            {showExamModal && (
                <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4">
                    <div className="bg-white rounded-2xl w-full max-w-lg p-6 shadow-2xl space-y-4">
                        <div className="flex items-center justify-between border-b pb-3">
                            <h2 className="text-lg font-black text-[#0B3A63]">
                                {editingExam ? 'Edit National Exam' : `Create National Exam (Grade ${selectedGrade})`}
                            </h2>
                            <button onClick={() => setShowExamModal(false)} className="p-1 text-gray-400 hover:text-gray-600">
                                <XMarkIcon className="w-5 h-5" />
                            </button>
                        </div>

                        <form onSubmit={handleSaveExam} className="space-y-4">
                            <div>
                                <span className="block text-xs font-extrabold text-gray-700 mb-1">Exam for</span>
                                <div className="flex items-center gap-2">
                                    <span className="px-3 py-1.5 rounded-lg bg-[#edf4fa] text-[#0F4C81] text-xs font-black">
                                        Grade {examForm.gradeLevel}
                                    </span>
                                    {Number(examForm.gradeLevel) === 12 && (
                                        <span className="px-3 py-1.5 rounded-lg bg-orange-50 text-[#d95314] border border-orange-200 text-xs font-black">
                                            {examForm.stream || 'COMMON'} Stream
                                        </span>
                                    )}
                                </div>
                            </div>

                            <div>
                                <label className="block text-xs font-extrabold text-gray-700 mb-1">Exam Title</label>
                                <input
                                    type="text"
                                    required
                                    value={examForm.title}
                                    onChange={(e) => setExamForm({ ...examForm, title: e.target.value })}
                                    placeholder={Number(examForm.gradeLevel) === 6
                                        ? 'e.g. 2022 English Exam for Grade 6'
                                        : Number(examForm.gradeLevel) === 8
                                            ? 'e.g. 2022 Mathematics Exam for Grade 8'
                                            : `e.g. 2022 Physics Exam for Grade 12 ${examForm.stream || 'NATURAL'} Stream`}
                                    className="w-full px-3.5 py-2.5 rounded-xl border border-gray-300 text-sm font-bold focus:border-[#0F4C81] focus:outline-none"
                                />
                            </div>

                            <div className="grid grid-cols-2 gap-3">
                                <div>
                                    <label className="block text-xs font-extrabold text-gray-700 mb-1">Exam Year</label>
                                    <input
                                        type="number"
                                        required
                                        value={examForm.year}
                                        onChange={(e) => setExamForm({ ...examForm, year: e.target.value })}
                                        className="w-full px-3.5 py-2.5 rounded-xl border border-gray-300 text-sm font-bold focus:border-[#0F4C81] focus:outline-none"
                                    />
                                </div>
                                <div>
                                    <label className="block text-xs font-extrabold text-gray-700 mb-1">Allowed Time (Minutes)</label>
                                    <input
                                        type="number"
                                        required
                                        min="1"
                                        value={examForm.durationMinutes}
                                        onChange={(e) => setExamForm({ ...examForm, durationMinutes: e.target.value })}
                                        className="w-full px-3.5 py-2.5 rounded-xl border border-gray-300 text-sm font-bold focus:border-[#0F4C81] focus:outline-none"
                                    />
                                </div>
                            </div>

                            <div>
                                <label className="block text-xs font-extrabold text-gray-700 mb-1">Subject</label>
                                <select
                                    required
                                    value={examForm.subjectId}
                                    onChange={(e) => setExamForm({ ...examForm, subjectId: e.target.value })}
                                    className="w-full px-3.5 py-2.5 rounded-xl border border-gray-300 text-sm font-bold focus:border-[#0F4C81] focus:outline-none"
                                >
                                    <option value="" disabled>
                                        {examSubjectOptions.length
                                            ? 'Select a subject'
                                            : 'No subjects available yet'}
                                    </option>
                                    {examSubjectOptions.map(subject => (
                                        <option key={subject.id} value={subject.id}>{subject.name}</option>
                                    ))}
                                </select>
                                {showQuickSubjectForm ? (
                                    <div className="mt-2 flex gap-2">
                                        <input
                                            type="text"
                                            autoFocus
                                            value={quickSubjectName}
                                            onChange={(e) => setQuickSubjectName(e.target.value)}
                                            placeholder="New subject name"
                                            className="min-w-0 flex-1 px-3 py-2 rounded-lg border border-gray-300 text-sm font-bold focus:border-[#0F4C81] focus:outline-none"
                                        />
                                        <button
                                            type="button"
                                            onClick={handleQuickCreateSubject}
                                            disabled={savingQuickSubject || !quickSubjectName.trim()}
                                            className="px-3 py-2 rounded-lg bg-[#0F4C81] text-white text-xs font-extrabold disabled:opacity-50"
                                        >
                                            {savingQuickSubject ? 'Adding...' : 'Add Subject'}
                                        </button>
                                        <button
                                            type="button"
                                            disabled={savingQuickSubject}
                                            onClick={() => {
                                                setShowQuickSubjectForm(false);
                                                setQuickSubjectName('');
                                            }}
                                            className="px-3 py-2 rounded-lg bg-gray-100 text-gray-600 text-xs font-extrabold disabled:opacity-50"
                                        >
                                            Cancel
                                        </button>
                                    </div>
                                ) : (
                                    <button
                                        type="button"
                                        onClick={() => setShowQuickSubjectForm(true)}
                                        className="mt-2 text-xs font-extrabold text-[#0F4C81] hover:underline"
                                    >
                                        {examSubjectOptions.length ? '+ Add a new subject' : '+ Create the first subject'}
                                    </button>
                                )}
                            </div>

                            <div className="grid grid-cols-2 gap-3">
                                <div>
                                    <label className="block text-xs font-extrabold text-gray-700 mb-1">Passing Score (%)</label>
                                    <input
                                        type="number"
                                        required
                                        min="0"
                                        max="100"
                                        value={examForm.passingScore}
                                        onChange={(e) => setExamForm({ ...examForm, passingScore: e.target.value })}
                                        className="w-full px-3.5 py-2.5 rounded-xl border border-gray-300 text-sm font-bold focus:border-[#0F4C81] focus:outline-none"
                                    />
                                </div>
                            </div>

                            <div className="flex items-center justify-end gap-2 pt-3 border-t">
                                <button
                                    type="button"
                                    onClick={() => setShowExamModal(false)}
                                    className="px-4 py-2 text-xs font-bold text-gray-500 hover:bg-gray-100 rounded-xl"
                                >
                                    Cancel
                                </button>
                                <button
                                    type="submit"
                                    disabled={submitting}
                                    className="px-5 py-2 bg-[#F26522] text-white font-extrabold text-xs rounded-xl hover:bg-orange-600 transition disabled:opacity-50 shadow-md shadow-orange-500/20"
                                >
                                    {submitting ? 'Saving...' : editingExam ? 'Update Exam' : 'Create Exam'}
                                </button>
                            </div>
                        </form>
                    </div>
                </div>
            )}

            {/* ══════════════════════════════════════════════════════════════════
                MODAL: ADD / EDIT MULTIPLE CHOICE QUESTION
               ══════════════════════════════════════════════════════════════════ */}
            {showQuestionModal && (
                <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4">
                    <div className="bg-white rounded-2xl w-full max-w-2xl max-h-[90vh] flex flex-col shadow-2xl overflow-hidden">
                        {/* Header */}
                        <div className="flex items-center justify-between px-6 py-4 border-b border-gray-200 bg-gray-50 shrink-0">
                            <div>
                                <h2 className="text-lg font-black text-[#0B3A63]">
                                    {editingQuestion ? 'Edit Question' : `Add Question (${(targetExamForQuestion || previewExam)?.title})`}
                                </h2>
                                <p className="text-[11px] font-bold text-gray-400">
                                    {selectedGrade === 6 ? 'Supports Amharic (አማርኛ) or English' : 'Standard 4-Choice Multiple Choice (A, B, C, D)'}
                                </p>
                            </div>
                            <button onClick={() => setShowQuestionModal(false)} className="p-1 text-gray-400 hover:text-gray-600">
                                <XMarkIcon className="w-5 h-5" />
                            </button>
                        </div>

                        {/* Scrollable Form Body */}
                        <div className="p-6 overflow-y-auto space-y-4 flex-1">
                            {/* Question Text */}
                            <div>
                                <label className="block text-xs font-extrabold text-gray-800 mb-1">
                                    Question Text {selectedGrade === 6 && <span className="text-[#F26522]">(የጥያቄው ጽሑፍ)</span>}
                                </label>
                                <textarea
                                    required
                                    rows="3"
                                    value={questionForm.text}
                                    onChange={(e) => setQuestionForm({ ...questionForm, text: e.target.value })}
                                    placeholder={
                                        selectedGrade === 6
                                            ? 'ለምሳሌ፦ 2x + 6 = 14 ከሆነ የ x ዋጋ ስንት ነው? / What is the value of x if 2x + 6 = 14?'
                                            : 'e.g. Which of the following is the SI unit of electric current?'
                                    }
                                    className="w-full px-3.5 py-2.5 rounded-xl border border-gray-300 text-sm font-bold focus:border-[#0F4C81] focus:outline-none"
                                />
                            </div>

                            {/* Question Image / Diagram Upload */}
                            <div>
                                <label className="block text-xs font-extrabold text-gray-700 mb-1">
                                    Question Image / Diagram (Optional)
                                </label>
                                <div className="flex items-center gap-3">
                                    <label className="cursor-pointer inline-flex items-center gap-2 px-3.5 py-2 rounded-xl border border-gray-300 bg-gray-50 hover:bg-gray-100 text-xs font-bold text-gray-700 transition">
                                        <PhotoIcon className="w-4 h-4 text-[#0F4C81]" />
                                        <span>{questionForm.resourcePreview ? 'Change Image' : 'Upload Image'}</span>
                                        <input
                                            type="file"
                                            accept="image/*"
                                            className="hidden"
                                            onChange={(e) => {
                                                const file = e.target.files?.[0];
                                                if (file) {
                                                    setQuestionForm({
                                                        ...questionForm,
                                                        resourceFile: file,
                                                        resourcePreview: URL.createObjectURL(file),
                                                        resourceUrl: ''
                                                    });
                                                }
                                            }}
                                        />
                                    </label>
                                    {questionForm.resourcePreview && (
                                        <div className="flex items-center gap-2">
                                            <img
                                                src={questionForm.resourcePreview}
                                                alt="Preview"
                                                className="h-10 w-10 object-cover rounded-lg border border-gray-200"
                                            />
                                            <button
                                                type="button"
                                                onClick={() => setQuestionForm({
                                                    ...questionForm,
                                                    resourceFile: null,
                                                    resourcePreview: '',
                                                    resourceUrl: ''
                                                })}
                                                className="text-red-500 hover:text-red-700 text-xs font-bold"
                                            >
                                                Remove
                                            </button>
                                        </div>
                                    )}
                                </div>
                            </div>

                            {/* 4 Multiple Choice Options (A, B, C, D) */}
                            <div>
                                <div className="flex items-center justify-between mb-2">
                                    <label className="text-xs font-black text-gray-800">
                                        Answer Options (Select the Correct Option)
                                    </label>
                                    <span className="text-[11px] font-bold text-gray-400">
                                        Click radio button to mark as correct
                                    </span>
                                </div>

                                <div className="space-y-2.5">
                                    {questionForm.options.map((opt, idx) => {
                                        const letter = String.fromCharCode(65 + idx);
                                        return (
                                            <div
                                                key={idx}
                                                className={`flex items-center gap-3 p-3 rounded-xl border transition ${
                                                    opt.isCorrect
                                                        ? 'bg-[#edf4fa] border-[#0F4C81] shadow-xs'
                                                        : 'bg-gray-50/50 border-gray-200'
                                                }`}
                                            >
                                                {/* Radio for correct */}
                                                <button
                                                    type="button"
                                                    onClick={() => {
                                                        const updated = questionForm.options.map((o, i) => ({
                                                            ...o,
                                                            isCorrect: i === idx
                                                        }));
                                                        setQuestionForm({ ...questionForm, options: updated });
                                                    }}
                                                    className={`w-7 h-7 rounded-lg flex items-center justify-center font-black text-xs shrink-0 transition ${
                                                        opt.isCorrect
                                                            ? 'bg-[#0F4C81] text-white shadow-xs'
                                                            : 'bg-gray-200 text-gray-600 hover:bg-gray-300'
                                                    }`}
                                                >
                                                    {opt.isCorrect ? <CheckIcon className="w-4 h-4 stroke-[3]" /> : letter}
                                                </button>

                                                {/* Option Text */}
                                                <div className="flex-1 flex items-center gap-2">
                                                    <input
                                                        type="text"
                                                        required={idx < 2 && !opt.imagePreview}
                                                        value={opt.text}
                                                        onChange={(e) => {
                                                            const updated = [...questionForm.options];
                                                            updated[idx].text = e.target.value;
                                                            setQuestionForm({ ...questionForm, options: updated });
                                                        }}
                                                        placeholder={`Option ${letter} ${selectedGrade === 6 ? '(ምርጫ ' + letter + ')' : ''}`}
                                                        className="flex-1 px-3 py-1.5 rounded-lg border border-gray-300 text-xs font-bold focus:border-[#0F4C81] focus:outline-none bg-white"
                                                    />
                                                    <label className="cursor-pointer p-1.5 rounded-lg border border-gray-200 hover:bg-gray-100 text-gray-500 hover:text-[#0F4C81] transition shrink-0" title="Upload image for this choice">
                                                        <PhotoIcon className="w-4 h-4" />
                                                        <input
                                                            type="file"
                                                            accept="image/*"
                                                            className="hidden"
                                                            onChange={(e) => {
                                                                const file = e.target.files?.[0];
                                                                if (file) {
                                                                    const updated = [...questionForm.options];
                                                                    updated[idx].imageFile = file;
                                                                    updated[idx].imagePreview = URL.createObjectURL(file);
                                                                    updated[idx].imageUrl = '';
                                                                    setQuestionForm({ ...questionForm, options: updated });
                                                                }
                                                            }}
                                                        />
                                                    </label>
                                                    {opt.imagePreview && (
                                                        <div className="relative group shrink-0">
                                                            <img
                                                                src={opt.imagePreview}
                                                                alt={`Choice ${letter}`}
                                                                className="w-7 h-7 object-cover rounded border border-gray-300"
                                                            />
                                                            <button
                                                                type="button"
                                                                onClick={() => {
                                                                    const updated = [...questionForm.options];
                                                                    updated[idx].imageFile = null;
                                                                    updated[idx].imagePreview = '';
                                                                    updated[idx].imageUrl = '';
                                                                    setQuestionForm({ ...questionForm, options: updated });
                                                                }}
                                                                className="absolute -top-1.5 -right-1.5 bg-red-500 text-white rounded-full p-0.5 hover:bg-red-600 shadow"
                                                                title="Remove image"
                                                            >
                                                                <XMarkIcon className="w-2.5 h-2.5" />
                                                            </button>
                                                        </div>
                                                    )}
                                                </div>

                                                {opt.isCorrect && (
                                                    <span className="text-[10px] font-black uppercase text-[#0B3A63] bg-[#0F4C81]/10 px-2 py-0.5 rounded">
                                                        Correct Answer
                                                    </span>
                                                )}
                                            </div>
                                        );
                                    })}
                                </div>
                            </div>

                            {/* Optional Explanation & Explanation Image */}
                            <div className="space-y-2">
                                <label className="block text-xs font-extrabold text-gray-700 mb-1">
                                    Solution Explanation (Shown to student after submitting exam)
                                </label>
                                <textarea
                                    rows="2"
                                    value={questionForm.explanation}
                                    onChange={(e) => setQuestionForm({ ...questionForm, explanation: e.target.value })}
                                    placeholder="Step-by-step solution or formula justification..."
                                    className="w-full px-3.5 py-2 rounded-xl border border-gray-300 text-xs font-medium focus:border-[#0F4C81] focus:outline-none"
                                />
                                <div className="flex items-center gap-3 pt-1">
                                    <label className="cursor-pointer inline-flex items-center gap-2 px-3 py-1.5 rounded-xl border border-gray-300 bg-gray-50 hover:bg-gray-100 text-xs font-bold text-gray-700 transition">
                                        <PhotoIcon className="w-4 h-4 text-[#0F4C81]" />
                                        <span>{questionForm.explanationImagePreview ? 'Change Explanation Image' : 'Upload Explanation Image'}</span>
                                        <input
                                            type="file"
                                            accept="image/*"
                                            className="hidden"
                                            onChange={(e) => {
                                                const file = e.target.files?.[0];
                                                if (file) {
                                                    setQuestionForm({
                                                        ...questionForm,
                                                        explanationImageFile: file,
                                                        explanationImagePreview: URL.createObjectURL(file),
                                                        explanationImageUrl: ''
                                                    });
                                                }
                                            }}
                                        />
                                    </label>
                                    {questionForm.explanationImagePreview && (
                                        <div className="flex items-center gap-2">
                                            <img
                                                src={questionForm.explanationImagePreview}
                                                alt="Explanation preview"
                                                className="h-10 w-10 object-cover rounded-lg border border-gray-200"
                                            />
                                            <button
                                                type="button"
                                                onClick={() => setQuestionForm({
                                                    ...questionForm,
                                                    explanationImageFile: null,
                                                    explanationImagePreview: '',
                                                    explanationImageUrl: ''
                                                })}
                                                className="text-red-500 hover:text-red-700 text-xs font-bold"
                                            >
                                                Remove
                                            </button>
                                        </div>
                                    )}
                                </div>
                            </div>
                        </div>

                        {/* Footer Actions */}
                        <div className="px-6 py-4 bg-gray-50 border-t border-gray-200 flex items-center justify-between shrink-0">
                            <button
                                type="button"
                                onClick={() => setShowQuestionModal(false)}
                                className="px-4 py-2 text-xs font-bold text-gray-500 hover:bg-gray-200 rounded-xl"
                            >
                                Cancel
                            </button>

                            <div className="flex items-center gap-2">
                                {!editingQuestion && (
                                    <button
                                        type="button"
                                        disabled={submitting}
                                        onClick={(e) => handleSaveQuestion(e, true)}
                                        className="px-4 py-2 bg-white border border-[#0F4C81] text-[#0F4C81] font-extrabold text-xs rounded-xl hover:bg-blue-50 transition disabled:opacity-50"
                                    >
                                        Save & Add Next Question
                                    </button>
                                )}
                                <button
                                    type="button"
                                    disabled={submitting}
                                    onClick={(e) => handleSaveQuestion(e, false)}
                                    className="px-5 py-2 bg-[#F26522] text-white font-extrabold text-xs rounded-xl hover:bg-orange-600 transition disabled:opacity-50 shadow-md shadow-orange-500/20"
                                >
                                    {submitting ? 'Saving...' : editingQuestion ? 'Update Question' : 'Save Question'}
                                </button>
                            </div>
                        </div>
                    </div>
                </div>
            )}

            {showImportModal && (
                <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
                    <section
                        role="dialog"
                        aria-modal="true"
                        aria-labelledby="national-exam-import-title"
                        className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-2xl bg-white p-6 shadow-2xl"
                    >
                        <div className="mb-5 flex items-center justify-between border-b border-gray-200 pb-3">
                            <div>
                                <h2 id="national-exam-import-title" className="text-lg font-black text-[#0B3A63]">
                                    Bulk import national exam
                                </h2>
                                <p className="mt-1 text-xs font-semibold text-gray-500">
                                    Import a CSV containing questions for one subject and grade. Rows are grouped into separate exams by year.
                                </p>
                            </div>
                            <button
                                type="button"
                                onClick={() => setShowImportModal(false)}
                                disabled={importingCsv}
                                className="rounded-lg p-1 text-gray-400 hover:text-gray-600 disabled:opacity-50"
                                aria-label="Close CSV import"
                            >
                                <XMarkIcon className="h-5 w-5" />
                            </button>
                        </div>

                        <form onSubmit={handleImportCsv} className="space-y-4">
                            <label className="block text-xs font-extrabold text-gray-700">
                                CSV file
                                <input
                                    type="file"
                                    accept=".csv,text/csv"
                                    required
                                    onChange={(event) => {
                                        setImportCsvFile(event.target.files?.[0] || null);
                                        setImportResult(null);
                                        setImportError('');
                                    }}
                                    className="mt-2 block w-full rounded-xl border border-gray-200 px-3 py-2 text-sm font-medium text-gray-700 file:mr-3 file:rounded-lg file:border-0 file:bg-[#edf4fa] file:px-3 file:py-2 file:font-bold file:text-[#0F4C81]"
                                />
                                <span className="mt-1 block font-medium text-gray-400">CSV files up to 10 MB.</span>
                            </label>

                            <div className="grid gap-3 sm:grid-cols-2">
                                <label className="block text-xs font-extrabold text-gray-700">
                                    Exam title <span className="font-medium text-gray-400">(optional)</span>
                                    <input
                                        type="text"
                                        maxLength={180}
                                        value={importTitle}
                                        onChange={(event) => setImportTitle(event.target.value)}
                                        placeholder="Generated from subject, grade, and each year if blank"
                                        className="mt-2 w-full rounded-xl border border-gray-300 px-3 py-2.5 text-sm font-bold focus:border-[#0F4C81] focus:outline-none"
                                    />
                                </label>
                                <label className="block text-xs font-extrabold text-gray-700">
                                    Allowed time (minutes)
                                    <input
                                        type="number"
                                        required
                                        min="1"
                                        max="600"
                                        value={importDuration}
                                        onChange={(event) => setImportDuration(event.target.value)}
                                        className="mt-2 w-full rounded-xl border border-gray-300 px-3 py-2.5 text-sm font-bold focus:border-[#0F4C81] focus:outline-none"
                                    />
                                </label>
                            </div>

                            <div className="rounded-xl border border-[#0F4C81]/20 bg-[#edf4fa] p-3">
                                <div className="mb-2 flex items-center justify-between gap-2">
                                    <p className="text-xs font-extrabold text-[#0B3A63]">CSV header and example row</p>
                                    <button
                                        type="button"
                                        onClick={handleDownloadCsvTemplate}
                                        className="inline-flex items-center gap-1.5 rounded-lg bg-white border border-[#0F4C81]/30 px-2.5 py-1 text-[11px] font-extrabold text-[#0F4C81] hover:bg-[#0F4C81] hover:text-white transition"
                                    >
                                        <ArrowDownTrayIcon className="h-3.5 w-3.5" />
                                        Download CSV Template
                                    </button>
                                </div>
                                <pre className="overflow-x-auto whitespace-pre-wrap break-words text-[11px] leading-5 text-gray-700">{`year,subject,grade,question_text,option_a,option_b,option_c,option_d,correct_answer,explanation,image_url
2020,History,12,What happened at Adwa in 1896?,Ethiopian victory,League founded,War ended,Canal opened,A,Ethiopia defeated the Italian invasion at Adwa.,`}</pre>
                                <p className="mt-2 text-[11px] font-medium text-gray-500">
                                    Every row must use the same subject and grade (different years split automatically). In Excel, always save as <strong>CSV UTF-8</strong> so Amharic text stays intact.
                                </p>
                            </div>

                            {importError && (
                                <div role="alert" className="rounded-xl border border-orange-300 bg-orange-50 px-3 py-2 text-sm font-semibold text-[#d95314]">
                                    {importError}
                                </div>
                            )}

                            {importResult && (
                                <div
                                    role={importResult.success ? 'status' : 'alert'}
                                    className={`space-y-2 rounded-xl border p-3 ${
                                        importResult.success
                                            ? 'border-[#0F4C81]/30 bg-[#edf4fa] text-[#0B3A63]'
                                            : 'border-orange-300 bg-orange-50 text-[#9a3412]'
                                    }`}
                                >
                                    <p className="text-sm font-extrabold">
                                        {importResult.message || 'Import processed.'}
                                    </p>
                                    <p className="text-xs font-semibold">
                                        Processed {importResult.totalRowsProcessed} row(s); inserted {importResult.insertedQuestions} question(s)
                                        {importResult.skippedDuplicates > 0 ? `; skipped ${importResult.skippedDuplicates} duplicate(s)` : ''}.
                                    </p>
                                    {(importResult.exams?.length > 0 || importResult.exam) && (
                                        <ul className="list-disc pl-5 text-xs">
                                            {(importResult.exams || [importResult.exam]).map((exam) => (
                                                <li key={exam.id}>{exam.year}: {exam.title}{exam.stream ? ` (${exam.stream})` : ''}</li>
                                            ))}
                                        </ul>
                                    )}
                                    {importResult.validationErrors?.length > 0 && (
                                        <ul className="max-h-40 list-disc space-y-1 overflow-y-auto pl-5 text-xs">
                                            {importResult.validationErrors.map((rowError, index) => (
                                                <li key={`${rowError.row}-${index}`}>
                                                    Row {rowError.row}: {rowError.errors.map((item) => `${item.field}: ${item.message}`).join('; ')}
                                                </li>
                                            ))}
                                        </ul>
                                    )}
                                </div>
                            )}

                            <div className="flex justify-end gap-2 border-t border-gray-200 pt-4">
                                <button
                                    type="button"
                                    onClick={() => setShowImportModal(false)}
                                    disabled={importingCsv}
                                    className="rounded-xl px-4 py-2 text-xs font-bold text-gray-600 hover:bg-gray-100 disabled:opacity-50"
                                >
                                    Close
                                </button>
                                <button
                                    type="submit"
                                    disabled={importingCsv || !importCsvFile}
                                    className="rounded-xl bg-[#0F4C81] px-5 py-2 text-xs font-extrabold text-white hover:bg-[#0B3A63] disabled:cursor-not-allowed disabled:opacity-50"
                                >
                                    {importingCsv ? 'Importing questions...' : 'Import CSV'}
                                </button>
                            </div>
                        </form>
                    </section>
                </div>
            )}
        </div>
    );
}
