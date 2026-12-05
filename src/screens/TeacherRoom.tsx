import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Image, Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import { C, F, S, body, eyebrow } from '../theme';
import { Colophon, Field, Header, Meta, PrimaryButton, Rule, Sparkle, TextLink } from '../components/ui';
import {
  ApiError,
  createLesson,
  deleteStudent,
  getStudent,
  listLessonPhotos,
  listLessons,
  todayISO,
  updateLesson,
  updateStudent,
  uploadLessonPhoto,
  uploadLessonPhotoNative,
  uploadVideo,
  uploadVideoNative,
} from '../lib/api';
import { koreanDate, shortDate, useStore } from '../store';
import { Lesson, Student } from '../types';

type Picked = { name: string; size?: number; file?: File | Blob; uri?: string; mime?: string };
/** 고른 사진 + 화면에 보여 줄 미리보기(웹은 object URL, 앱은 기기 uri) */
type PhotoPick = Picked & { preview: string };

const mb = (bytes?: number) => (bytes ? `${(bytes / 1024 / 1024).toFixed(1)}MB` : '');

/** 사진 여러 장을 한 번에 고를 수 있는 상한 — 저장은 한 장씩 올린다. */
const MAX_PHOTOS = 20;

export default function TeacherRoomScreen({
  studentId,
  onBack,
}: {
  studentId: string;
  onBack: () => void;
}) {
  const { reload } = useStore();
  const [student, setStudent] = useState<Student | null>(null);
  const [lessons, setLessons] = useState<Lesson[]>([]);
  const [photoCounts, setPhotoCounts] = useState<Record<string, number>>({});
  const [loading, setLoading] = useState(true);

  const [topic, setTopic] = useState('');
  const [words, setWords] = useState('');
  const [comment, setComment] = useState('');
  const [mission, setMission] = useState('');
  const [video, setVideo] = useState<Picked | null>(null);
  const [photos, setPhotos] = useState<PhotoPick[]>([]);
  const [hint, setHint] = useState('');
  const [progress, setProgress] = useState('');
  const [saving, setSaving] = useState(false);
  const [done, setDone] = useState(false);
  const [savedPhotos, setSavedPhotos] = useState(0);

  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);

  // 방 정보(이름·나이/반) 수정
  const [editInfo, setEditInfo] = useState(false);
  const [infoForm, setInfoForm] = useState({ name: '', ageLabel: '' });
  const [infoMsg, setInfoMsg] = useState('');
  const [infoError, setInfoError] = useState('');
  const [infoSaving, setInfoSaving] = useState(false);

  // 지난 수업 기록 수정
  const [editLessonId, setEditLessonId] = useState<string | null>(null);
  const [editLesson, setEditLesson] = useState({
    lessonDate: '',
    title: '',
    words: '',
    summary: '',
    homework: '',
  });
  const [lessonMsg, setLessonMsg] = useState('');
  const [lessonSaving, setLessonSaving] = useState(false);

  const videoInputRef = useRef<any>(null);
  const photoInputRef = useRef<any>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [s, rows, taken] = await Promise.all([
        getStudent(studentId),
        listLessons(studentId),
        listLessonPhotos(studentId),
      ]);
      setStudent(s);
      setLessons(rows);
      const counts: Record<string, number> = {};
      Object.keys(taken).forEach((id) => {
        counts[id] = taken[id].length;
      });
      setPhotoCounts(counts);
    } catch {
      setHint('아이 방을 불러오지 못했습니다.');
    } finally {
      setLoading(false);
    }
  }, [studentId]);

  useEffect(() => {
    void load();
  }, [load]);

  const pickVideo = async (from: 'library' | 'camera') => {
    setHint('');
    setProgress('');
    try {
      if (Platform.OS === 'web') {
        videoInputRef.current?.click();
        return;
      }
      const perm =
        from === 'camera'
          ? await ImagePicker.requestCameraPermissionsAsync()
          : await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!perm.granted) {
        setHint('카메라·사진 접근 권한이 필요합니다. 기기 설정에서 허용해 주세요.');
        return;
      }
      const res =
        from === 'camera'
          ? await ImagePicker.launchCameraAsync({ mediaTypes: ['videos'], videoMaxDuration: 600, quality: 1 })
          : await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['videos'], quality: 1 });
      if (res.canceled || !res.assets?.length) return;
      const a = res.assets[0];
      setVideo({
        uri: a.uri,
        name: a.fileName || `class-${Date.now()}.mp4`,
        size: a.fileSize,
        mime: a.mimeType ?? 'video/mp4',
      });
    } catch {
      setHint('영상을 불러오지 못했습니다. 다시 시도해 주세요.');
    }
  };

  /** 사진 — 웹은 사진첩·파일에서 여러 장, 앱은 사진첩 다중 선택 또는 카메라 한 장. */
  const pickPhotos = async (from: 'library' | 'camera') => {
    setHint('');
    setProgress('');
    setDone(false);
    try {
      if (Platform.OS === 'web') {
        photoInputRef.current?.click();
        return;
      }
      const perm =
        from === 'camera'
          ? await ImagePicker.requestCameraPermissionsAsync()
          : await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!perm.granted) {
        setHint('카메라·사진 접근 권한이 필요합니다. 기기 설정에서 허용해 주세요.');
        return;
      }
      const res =
        from === 'camera'
          ? await ImagePicker.launchCameraAsync({ mediaTypes: ['images'], quality: 0.85 })
          : await ImagePicker.launchImageLibraryAsync({
              mediaTypes: ['images'],
              allowsMultipleSelection: true,
              selectionLimit: MAX_PHOTOS,
              quality: 0.85,
            });
      if (res.canceled || !res.assets?.length) return;
      const picked: PhotoPick[] = res.assets.slice(0, MAX_PHOTOS).map((a, i) => ({
        uri: a.uri,
        preview: a.uri,
        name: a.fileName || `class-photo-${Date.now()}-${i + 1}.jpg`,
        size: a.fileSize,
        mime: a.mimeType ?? 'image/jpeg',
      }));
      addPhotos(picked);
    } catch {
      setHint('사진을 불러오지 못했습니다. 다시 시도해 주세요.');
    }
  };

  const addPhotos = (picked: PhotoPick[]) => {
    setPhotos((prev) => {
      const room = MAX_PHOTOS - prev.length;
      if (room <= 0) {
        setHint(`사진은 한 번에 ${MAX_PHOTOS}장까지 올릴 수 있습니다.`);
        return prev;
      }
      if (picked.length > room) setHint(`사진은 한 번에 ${MAX_PHOTOS}장까지 올릴 수 있습니다.`);
      return [...prev, ...picked.slice(0, room)];
    });
  };

  const removePhoto = (index: number) => {
    setPhotos((prev) => {
      const target = prev[index];
      if (target && target.preview.startsWith('blob:')) {
        try {
          URL.revokeObjectURL(target.preview);
        } catch {
          /* 미리보기 정리 실패는 무시한다. */
        }
      }
      return prev.filter((_, i) => i !== index);
    });
  };

  const resetForm = () => {
    setTopic('');
    setWords('');
    setComment('');
    setMission('');
    setVideo(null);
    setPhotos((prev) => {
      prev.forEach((p) => {
        if (p.preview.startsWith('blob:')) {
          try {
            URL.revokeObjectURL(p.preview);
          } catch {
            /* 무시 */
          }
        }
      });
      return [];
    });
  };

  const save = async () => {
    if (saving) return;
    setHint('');
    setDone(false);
    if (!topic.trim()) {
      setHint('오늘의 주제를 먼저 적어 주세요.');
      return;
    }
    setSaving(true);
    try {
      let path: string | null = null;
      if (video) {
        setProgress(video.size ? `영상을 올리는 중… (${mb(video.size)})` : '영상을 올리는 중…');
        path = video.file
          ? await uploadVideo(studentId, video.file, video.name)
          : await uploadVideoNative(studentId, video.uri!, video.name, video.mime ?? 'video/mp4');
      }
      setProgress('노트를 저장하는 중…');
      const list = words
        .split(',')
        .map((w) => w.trim())
        .filter(Boolean);
      const lesson = await createLesson({
        studentId,
        title: topic,
        summary: comment,
        homework: mission,
        words: list,
        videoPath: path,
      });

      // 사진은 수업을 저장한 뒤 그 수업 id로 한 장씩 올린다.
      let uploaded = 0;
      const failed: string[] = [];
      for (let i = 0; i < photos.length; i += 1) {
        const ph = photos[i];
        setProgress(`사진 ${i + 1}/${photos.length}장 올리는 중…`);
        try {
          if (ph.file) await uploadLessonPhoto(studentId, lesson.id, ph.file, ph.name, i + 1);
          else await uploadLessonPhotoNative(studentId, lesson.id, ph.uri!, ph.name, ph.mime ?? 'image/jpeg', i + 1);
          uploaded += 1;
        } catch {
          failed.push(ph.name);
        }
      }
      setSavedPhotos(uploaded);

      setProgress('');
      resetForm();
      setDone(true);
      if (failed.length) {
        setHint(`노트는 저장됐지만 사진 ${failed.length}장은 올라가지 않았습니다. 다시 올려 주세요.`);
      }
      await load();
    } catch (e) {
      setProgress('');
      setHint(e instanceof ApiError ? e.message : '저장하지 못했습니다. 잠시 뒤 다시 시도해 주세요.');
    } finally {
      setSaving(false);
    }
  };

  const openInfoEdit = () => {
    setInfoForm({ name: student?.name ?? '', ageLabel: student?.age_label ?? '' });
    setInfoMsg('');
    setInfoError('');
    setEditInfo(true);
    setEditLessonId(null);
    setLessonMsg('');
  };

  const closeInfoEdit = () => {
    setEditInfo(false);
    setInfoMsg('');
    setInfoError('');
  };

  const saveInfo = async () => {
    if (!student || infoSaving) return;
    setInfoMsg('');
    setInfoError('');
    setInfoSaving(true);
    try {
      const updated = await updateStudent(student.id, infoForm);
      setStudent(updated);
      setEditInfo(false);
      setInfoMsg(`방 정보를 고쳤습니다. ${updated.name}의 어머님 계정에도 바로 보입니다.`);
      await reload();
    } catch (e) {
      setInfoError(
        e instanceof ApiError ? e.message : '방 정보를 수정하지 못했습니다. 잠시 뒤 다시 시도해 주세요.',
      );
    } finally {
      setInfoSaving(false);
    }
  };

  const openLessonEdit = (l: Lesson) => {
    setEditLessonId(l.id);
    setEditLesson({
      lessonDate: l.lesson_date,
      title: l.title,
      words: (l.words ?? []).join(', '),
      summary: l.summary ?? '',
      homework: l.homework ?? '',
    });
    setLessonMsg('');
    setEditInfo(false);
    setInfoMsg('');
  };

  const saveLesson = async () => {
    if (!editLessonId || lessonSaving) return;
    setLessonMsg('');
    setLessonSaving(true);
    try {
      const updated = await updateLesson(editLessonId, {
        lessonDate: editLesson.lessonDate,
        title: editLesson.title,
        summary: editLesson.summary,
        homework: editLesson.homework,
        words: editLesson.words
          .split(',')
          .map((w) => w.trim())
          .filter(Boolean),
      });
      setLessons((prev) =>
        prev
          .map((x) => (x.id === updated.id ? updated : x))
          .sort((a, b) =>
            b.lesson_date.localeCompare(a.lesson_date) ||
            (b.created_at ?? '').localeCompare(a.created_at ?? ''),
          ),
      );
      setEditLessonId(null);
      setLessonMsg(`${shortDate(updated.lesson_date)} 수업 기록을 고쳤습니다. 어머님 계정에도 바로 반영됩니다.`);
    } catch (e) {
      setLessonMsg(e instanceof ApiError ? e.message : '수업 기록을 수정하지 못했습니다. 잠시 뒤 다시 시도해 주세요.');
    } finally {
      setLessonSaving(false);
    }
  };

  const removeRoom = async () => {
    if (deleting) return;
    setDeleting(true);
    try {
      await deleteStudent(studentId);
      await reload();
      onBack();
    } catch (e) {
      setHint(e instanceof ApiError ? e.message : '아이 방을 지우지 못했습니다.');
      setDeleting(false);
    }
  };

  const name = student?.name ?? '';

  const webInputs =
    Platform.OS === 'web' ? (
      <>
        {React.createElement('input', {
          ref: videoInputRef,
          type: 'file',
          accept: 'video/*',
          style: { display: 'none' },
          onChange: (e: any) => {
            const f: File | undefined = e?.target?.files?.[0];
            if (f) setVideo({ file: f, name: f.name, size: f.size, mime: f.type });
            if (e?.target) e.target.value = '';
          },
        })}
        {React.createElement('input', {
          ref: photoInputRef,
          type: 'file',
          accept: 'image/*',
          multiple: true,
          style: { display: 'none' },
          onChange: (e: any) => {
            const files: File[] = Array.from(e?.target?.files ?? []);
            if (files.length) {
              addPhotos(
                files.map((f, i) => ({
                  file: f,
                  name: f.name || `class-photo-${Date.now()}-${i + 1}.jpg`,
                  size: f.size,
                  mime: f.type || 'image/jpeg',
                  preview: URL.createObjectURL(f),
                })),
              );
            }
            if (e?.target) e.target.value = '';
          },
        })}
      </>
    ) : null;

  return (
    <View style={{ flex: 1, backgroundColor: C.paper }}>
      {webInputs}
      <Header folio={`03 — ${name || 'STUDIO'}`} onBack={onBack} />
      <ScrollView
        contentContainerStyle={{ paddingHorizontal: S.pad, paddingTop: 22, paddingBottom: 44 }}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
          <Text style={[eyebrow, { color: C.clay }]}>{student?.age_label ? student.age_label : 'STUDENT ROOM'}</Text>
          <Meta style={{ color: C.ink40 }}>{koreanDate(todayISO())}</Meta>
        </View>

        <Text style={s.title}>{name} 전용 방</Text>
        <View style={{ flexDirection: 'row', marginTop: 12 }}>
          <View style={{ width: 1, backgroundColor: C.sage, opacity: 0.5, marginRight: 12 }} />
          <Text style={s.privacy}>
            여기 올린 영상·사진과 노트는 {name}의 어머님 계정에만 보입니다.{'\n'}
            다른 아이의 방으로는 복사되지 않습니다.
          </Text>
        </View>

        {/* 방 정보 — 이름·나이/반을 여기서 고친다 */}
        <View style={s.infoBar}>
          <View style={{ flex: 1, paddingRight: 12 }}>
            <Meta style={{ color: C.ink40 }}>
              {student?.age_label ? student.age_label : '나이 · 반 미기입'} · 어머님 아이디 {student?.parent_username ?? '—'}
            </Meta>
            {infoMsg ? <Text style={s.infoMsg}>{infoMsg}</Text> : null}
          </View>
          {editInfo ? (
            <TextLink label="닫기" onPress={closeInfoEdit} color={C.ink40} />
          ) : (
            <TextLink label="방 정보 수정" onPress={openInfoEdit} color={C.clay} />
          )}
        </View>

        {editInfo ? (
          <View style={s.infoForm}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 }}>
              <Text style={[eyebrow, { fontSize: 8.5, letterSpacing: 2 }]}>EDIT ROOM</Text>
              <Meta style={{ color: C.ink40 }}>어머님 계정에 바로 반영</Meta>
            </View>
            <Field
              label="아이 이름"
              placeholder="예: 지우"
              value={infoForm.name}
              onChangeText={(t) => {
                setInfoForm((f) => ({ ...f, name: t }));
                setInfoError('');
              }}
            />
            <Field
              label="나이 · 반"
              hint="선택"
              placeholder="예: 6세 · 화목"
              value={infoForm.ageLabel}
              onChangeText={(t) => {
                setInfoForm((f) => ({ ...f, ageLabel: t }));
                setInfoError('');
              }}
            />
            <View style={s.infoAccount}>
              <Text style={[eyebrow, { fontSize: 8, letterSpacing: 1.6 }]}>어머님 아이디</Text>
              <Text style={s.infoAccountValue}>{student?.parent_username ?? '—'}</Text>
              <Text style={s.infoAccountNote}>
                로그인 계정과 묶여 있어 여기서는 바꿀 수 없습니다. 아이디를 바꾸려면 방을 새로 만들어 주세요.
              </Text>
            </View>
            {infoError ? <Text style={s.hint}>{infoError}</Text> : null}
            <PrimaryButton
              label={infoSaving ? '저장하는 중…' : '방 정보 저장'}
              onPress={saveInfo}
              disabled={infoSaving}
            />
          </View>
        ) : null}

        {/* 01 영상 */}
        <View style={{ marginTop: 28, flexDirection: 'row', justifyContent: 'space-between' }}>
          <Text style={[eyebrow, { fontSize: 8.5, letterSpacing: 2 }]}>01 · CLASS VIDEO</Text>
          <Meta style={{ color: video ? C.clay : C.ink40 }}>{video ? 'READY' : 'MP4 · MOV'}</Meta>
        </View>
        <View style={{ marginTop: 10 }}>
          <View style={s.upload}>
            {video ? (
              <View>
                <Text style={s.fileName}>{video.name}</Text>
                <View style={{ flexDirection: 'row', alignItems: 'center', marginTop: 6 }}>
                  <Sparkle size={5} color={C.clay} />
                  <Meta style={{ color: C.clay, marginLeft: 6 }}>
                    {mb(video.size) ? `${mb(video.size)} · ` : ''}올릴 준비됨
                  </Meta>
                </View>
                <View style={{ flexDirection: 'row', marginTop: 14 }}>
                  <TextLink label="다른 영상 선택" onPress={() => pickVideo('library')} />
                  <View style={{ width: 18 }} />
                  <TextLink label="지우기" onPress={() => setVideo(null)} color={C.ink40} />
                </View>
              </View>
            ) : (
              <View>
                <Text style={s.uploadTitle}>오늘 찍은 수업 영상을 올리세요.</Text>
                <Text style={s.uploadSub}>아이의 방에만 저장되고, 어머님만 볼 수 있습니다.</Text>
                <View style={{ flexDirection: 'row', alignItems: 'center', marginTop: 16 }}>
                  <Pressable onPress={() => pickVideo('library')}>
                    <Text style={s.pick}>{Platform.OS === 'web' ? '영상 파일 선택' : '갤러리에서 선택'}</Text>
                  </Pressable>
                  {Platform.OS !== 'web' ? (
                    <>
                      <View style={{ width: 1, height: 10, backgroundColor: C.ruleStrong, marginHorizontal: 14 }} />
                      <Pressable onPress={() => pickVideo('camera')}>
                        <Text style={s.pick}>촬영하기</Text>
                      </Pressable>
                    </>
                  ) : null}
                </View>
              </View>
            )}
          </View>
        </View>

        {/* 02 사진 */}
        <View style={{ marginTop: 30, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
          <Text style={[eyebrow, { fontSize: 8.5, letterSpacing: 2 }]}>02 · CLASS PHOTOS</Text>
          <Meta style={{ color: photos.length ? C.clay : C.ink40 }}>
            {photos.length ? `${photos.length} / ${MAX_PHOTOS}` : 'JPG · HEIC · PNG'}
          </Meta>
        </View>
        <View style={{ marginTop: 10 }}>
          {photos.length ? (
            <View>
              <View style={s.photoGrid}>
                {photos.map((p, i) => (
                  <View key={`${p.name}-${i}`} style={s.photoCell}>
                    <Image source={{ uri: p.preview }} style={s.photoImg} resizeMode="cover" />
                    <Pressable onPress={() => removePhoto(i)} style={s.photoRemove} hitSlop={6}>
                      <Text style={s.photoRemoveText}>×</Text>
                    </Pressable>
                  </View>
                ))}
              </View>
              <View style={{ flexDirection: 'row', alignItems: 'center', marginTop: 12 }}>
                <Pressable onPress={() => pickPhotos('library')}>
                  <Text style={s.pick}>{Platform.OS === 'web' ? '사진 더 고르기' : '사진첩에서 더 고르기'}</Text>
                </Pressable>
                {Platform.OS !== 'web' ? (
                  <>
                    <View style={{ width: 1, height: 10, backgroundColor: C.ruleStrong, marginHorizontal: 14 }} />
                    <Pressable onPress={() => pickPhotos('camera')}>
                      <Text style={s.pick}>한 장 찍기</Text>
                    </Pressable>
                  </>
                ) : null}
                <View style={{ flex: 1 }} />
                <TextLink label="모두 지우기" onPress={() => setPhotos([])} color={C.ink40} />
              </View>
            </View>
          ) : (
            <View style={s.upload}>
              <Text style={s.uploadTitle}>오늘 수업 사진을 올리세요.</Text>
              <Text style={s.uploadSub}>
                여러 장을 한 번에 고를 수 있습니다. 영상 없이 사진과 노트만 올려도 됩니다.
              </Text>
              <View style={{ flexDirection: 'row', alignItems: 'center', marginTop: 16 }}>
                <Pressable onPress={() => pickPhotos('library')}>
                  <Text style={s.pick}>{Platform.OS === 'web' ? '사진 선택 (여러 장)' : '사진첩에서 선택'}</Text>
                </Pressable>
                {Platform.OS !== 'web' ? (
                  <>
                    <View style={{ width: 1, height: 10, backgroundColor: C.ruleStrong, marginHorizontal: 14 }} />
                    <Pressable onPress={() => pickPhotos('camera')}>
                      <Text style={s.pick}>촬영하기</Text>
                    </Pressable>
                  </>
                ) : null}
              </View>
            </View>
          )}
        </View>

        {/* 03 노트 */}
        <View style={{ marginTop: 30, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
          <Text style={[eyebrow, { fontSize: 8.5, letterSpacing: 2 }]}>03 · LESSON NOTE</Text>
          <Meta style={{ color: C.ink40 }}>BY BOMI</Meta>
        </View>

        <View style={{ marginTop: 18 }}>
          <Field
            label="TODAY'S TOPIC"
            value={topic}
            onChangeText={setTopic}
            placeholder="Short a — cat · hat · map"
            multiline
            minLines={1}
          />
          <Field
            label="KEY WORDS"
            hint="콤마로 구분"
            value={words}
            onChangeText={setWords}
            placeholder="cat, hat, map"
            autoCapitalize="none"
          />
          <Field
            label="OBSERVATION · 성향과 강점"
            value={comment}
            onChangeText={setComment}
            placeholder="오늘 아이가 보인 장면과 강점을 적어 주세요."
            multiline
          />
          <Field
            label="HOME MISSION · 5분"
            value={mission}
            onChangeText={setMission}
            placeholder="집에서 부모님과 해볼 짧은 놀이"
            multiline
          />
        </View>

        {hint ? <Text style={s.hint}>{hint}</Text> : null}
        {progress ? <Text style={s.progress}>{progress}</Text> : null}

        <PrimaryButton
          label={saving ? '올리는 중…' : done ? '한 번 더 올리기' : '이 방에 올리기'}
          onPress={save}
          disabled={saving}
        />

        <Text style={s.footNote}>저장하면 {name}의 어머님 계정에 즉시 반영됩니다.</Text>

        {done ? (
          <View style={s.done}>
            <View style={{ flexDirection: 'row', alignItems: 'center' }}>
              <Sparkle size={7} color={C.sage} />
              <Text style={[eyebrow, { marginLeft: 8, color: C.sage, fontSize: 8.5, letterSpacing: 2 }]}>DELIVERED</Text>
            </View>
            <Text style={s.doneTitle}>올렸습니다.</Text>
            <Text style={s.doneBody}>
              {name}의 어머님 계정에 {savedPhotos ? `사진 ${savedPhotos}장과 ` : ''}영상·노트가 도착했습니다.{'\n'}
              다른 아이의 방에는 아무것도 나타나지 않습니다.
            </Text>
          </View>
        ) : null}

        {/* 지난 기록 */}
        <View style={{ marginTop: 34 }}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginBottom: 8 }}>
            <Text style={[eyebrow, { fontSize: 8.5, letterSpacing: 2 }]}>RECORDS IN THIS ROOM</Text>
            <Meta style={{ color: C.ink40 }}>{lessons.length}</Meta>
          </View>
          <Rule />
          {lessonMsg ? <Text style={s.lessonMsg}>{lessonMsg}</Text> : null}
          {loading ? (
            <Text style={s.quiet}>불러오는 중…</Text>
          ) : lessons.length === 0 ? (
            <Text style={s.quiet}>이 방에는 아직 기록이 없습니다.</Text>
          ) : (
            lessons.map((l) => {
              const n = photoCounts[l.id] ?? 0;
              const marks = [l.video_path ? 'FILM' : '', n ? `PHOTO ${n}` : ''].filter(Boolean);

              if (editLessonId === l.id) {
                return (
                  <View key={l.id} style={s.lessonForm}>
                    <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 }}>
                      <Text style={[eyebrow, { fontSize: 8.5, letterSpacing: 2 }]}>EDIT RECORD</Text>
                      <TextLink
                        label="닫기"
                        onPress={() => {
                          setEditLessonId(null);
                          setLessonMsg('');
                        }}
                        color={C.ink40}
                      />
                    </View>
                    <Field
                      label="수업 날짜"
                      hint="YYYY-MM-DD"
                      placeholder="2026-12-05"
                      autoCapitalize="none"
                      autoCorrect={false}
                      value={editLesson.lessonDate}
                      onChangeText={(t) => {
                        setEditLesson((f) => ({ ...f, lessonDate: t }));
                        setLessonMsg('');
                      }}
                    />
                    <Field
                      label="TODAY'S TOPIC"
                      placeholder="Short a — cat · hat · map"
                      multiline
                      minLines={1}
                      value={editLesson.title}
                      onChangeText={(t) => {
                        setEditLesson((f) => ({ ...f, title: t }));
                        setLessonMsg('');
                      }}
                    />
                    <Field
                      label="KEY WORDS"
                      hint="콤마로 구분"
                      placeholder="cat, hat, map"
                      autoCapitalize="none"
                      value={editLesson.words}
                      onChangeText={(t) => setEditLesson((f) => ({ ...f, words: t }))}
                    />
                    <Field
                      label="OBSERVATION · 성향과 강점"
                      placeholder="오늘 아이가 보인 장면과 강점"
                      multiline
                      value={editLesson.summary}
                      onChangeText={(t) => setEditLesson((f) => ({ ...f, summary: t }))}
                    />
                    <Field
                      label="HOME MISSION · 5분"
                      placeholder="집에서 부모님과 해볼 짧은 놀이"
                      multiline
                      value={editLesson.homework}
                      onChangeText={(t) => setEditLesson((f) => ({ ...f, homework: t }))}
                    />
                    {marks.length ? (
                      <Text style={s.lessonKeep}>
                        {l.video_path ? '영상' : ''}
                        {l.video_path && n ? '과 ' : ''}
                        {n ? `사진 ${n}장` : ''}은 그대로 남습니다.
                      </Text>
                    ) : null}
                    {lessonMsg ? <Text style={s.hint}>{lessonMsg}</Text> : null}
                    <PrimaryButton
                      label={lessonSaving ? '저장하는 중…' : '수업 기록 저장'}
                      onPress={saveLesson}
                      disabled={lessonSaving}
                    />
                  </View>
                );
              }

              return (
                <View key={l.id}>
                  <View style={s.recordRow}>
                    <View style={{ width: 58 }}>
                      <Text style={s.recordDate}>{shortDate(l.lesson_date)}</Text>
                      <Text style={s.recordMeta}>{marks.length ? marks.join(' · ') : 'NOTE'}</Text>
                    </View>
                    <Text style={s.recordTitle}>{l.title}</Text>
                    <TextLink label="수정" onPress={() => openLessonEdit(l)} color={C.ink40} />
                  </View>
                  <Rule />
                </View>
              );
            })
          )}
        </View>

        {/* 방 지우기 */}
        <View style={{ marginTop: 30 }}>
          <Rule />
          <View style={{ paddingTop: 14 }}>
            {confirmDelete ? (
              <View>
                <Text style={s.dangerText}>
                  {name}의 방과 모든 영상·사진·노트를 지웁니다. 되돌릴 수 없습니다.
                </Text>
                <View style={{ flexDirection: 'row', alignItems: 'center', marginTop: 8 }}>
                  <PrimaryButton label={deleting ? '지우는 중…' : '정말 지우기'} onPress={removeRoom} disabled={deleting} />
                </View>
                <View style={{ marginTop: 12 }}>
                  <TextLink label=" 취소" onPress={() => setConfirmDelete(false)} color={C.ink40} />
                </View>
              </View>
            ) : (
              <TextLink label="이 방 지우기" onPress={() => setConfirmDelete(true)} color={C.ink40} />
            )}
          </View>
        </View>

        <Colophon note={`STUDIO · ${name}`} />
      </ScrollView>
    </View>
  );
}

const s = StyleSheet.create({
  title: {
    fontFamily: F.krSerif,
    fontSize: 26,
    lineHeight: 38,
    color: C.ink,
    marginTop: 10,
    letterSpacing: -0.3,
  },
  privacy: {
    flex: 1,
    fontFamily: F.krSans,
    fontSize: 11,
    lineHeight: 18,
    color: C.ink55,
  },
  upload: {
    borderWidth: S.hair,
    borderColor: C.ruleStrong,
    padding: 16,
    backgroundColor: C.paperShade,
  },
  uploadTitle: {
    fontFamily: F.krSans,
    fontSize: 13,
    color: C.ink,
  },
  uploadSub: {
    fontFamily: F.krSans,
    fontSize: 10.5,
    lineHeight: 17,
    color: C.ink40,
    marginTop: 5,
  },
  pick: {
    fontFamily: F.krSans,
    fontSize: 12,
    color: C.clay,
    textDecorationLine: 'underline',
    textDecorationColor: 'rgba(164,87,47,0.4)',
  },
  fileName: {
    fontFamily: F.serif,
    fontSize: 18,
    color: C.ink,
    letterSpacing: -0.2,
  },
  photoGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
  },
  photoCell: {
    width: '30.5%',
    aspectRatio: 1,
    marginRight: '2.5%',
    marginBottom: 8,
    borderWidth: S.hair,
    borderColor: C.ruleStrong,
    backgroundColor: C.paperShade,
    overflow: 'hidden',
  },
  photoImg: { width: '100%', height: '100%' },
  photoRemove: {
    position: 'absolute',
    top: 0,
    right: 0,
    width: 22,
    height: 22,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(250,247,242,0.92)',
    borderLeftWidth: S.hair,
    borderBottomWidth: S.hair,
    borderColor: C.ruleStrong,
  },
  photoRemoveText: {
    fontFamily: F.sans,
    fontSize: 13,
    lineHeight: 15,
    color: C.ink70,
  },
  hint: {
    fontFamily: F.krSans,
    fontSize: 11.5,
    lineHeight: 18,
    color: C.clay,
    marginBottom: 12,
    marginTop: -4,
  },
  progress: {
    fontFamily: F.krSans,
    fontSize: 11.5,
    color: C.sage,
    marginBottom: 12,
    marginTop: -4,
  },
  footNote: {
    fontFamily: F.krSans,
    fontSize: 10.5,
    color: C.ink40,
    marginTop: 12,
    textAlign: 'center',
  },
  done: {
    marginTop: 26,
    paddingTop: 18,
    borderTopWidth: S.hair,
    borderTopColor: C.ruleStrong,
  },
  doneTitle: {
    fontFamily: F.krSerif,
    fontSize: 20,
    color: C.ink,
    marginTop: 10,
  },
  doneBody: {
    ...body,
    fontSize: 12,
    lineHeight: 20,
    marginTop: 6,
  },
  recordRow: { paddingVertical: 13, flexDirection: 'row', alignItems: 'center' },
  recordDate: { fontFamily: F.mono, fontSize: 11, color: C.ink },
  recordMeta: { fontFamily: F.mono, fontSize: 9, color: C.ink40, marginTop: 3 },
  recordTitle: { flex: 1, fontFamily: F.krSans, fontSize: 13, color: C.ink },
  quiet: { fontFamily: F.krSans, fontSize: 11.5, color: C.ink40, paddingVertical: 16 },
  infoBar: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 18,
    paddingTop: 12,
    borderTopWidth: S.hair,
    borderTopColor: C.rule,
  },
  infoMsg: {
    fontFamily: F.krSans,
    fontSize: 11,
    lineHeight: 17,
    color: C.sage,
    marginTop: 4,
  },
  infoForm: {
    borderWidth: S.hair,
    borderColor: C.ruleStrong,
    padding: 16,
    paddingBottom: 18,
    backgroundColor: C.paperShade,
    marginTop: 14,
  },
  infoAccount: {
    borderTopWidth: S.hair,
    borderTopColor: C.rule,
    paddingTop: 12,
    marginBottom: 20,
  },
  infoAccountValue: {
    fontFamily: F.mono,
    fontSize: 12,
    color: C.ink,
    marginTop: 4,
  },
  infoAccountNote: {
    fontFamily: F.krSans,
    fontSize: 10.5,
    lineHeight: 17,
    color: C.ink40,
    marginTop: 5,
  },
  lessonForm: {
    borderWidth: S.hair,
    borderColor: C.ruleStrong,
    padding: 16,
    paddingBottom: 18,
    backgroundColor: C.paperShade,
    marginVertical: 12,
  },
  lessonMsg: {
    fontFamily: F.krSans,
    fontSize: 11.5,
    lineHeight: 18,
    color: C.sage,
    marginTop: 10,
  },
  lessonKeep: {
    fontFamily: F.krSans,
    fontSize: 10.5,
    lineHeight: 17,
    color: C.ink40,
    marginBottom: 16,
    marginTop: -4,
  },
  dangerText: { fontFamily: F.krSans, fontSize: 12, lineHeight: 19, color: C.clay },
});
