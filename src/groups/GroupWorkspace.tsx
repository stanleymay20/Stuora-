import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Platform, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import { supabase } from '../backend/supabase';
import { useAuth } from '../account/AuthProvider';
import type { Database } from '../backend/database.types';
import ReportButton from '../moderation/ReportButton';
import { features } from '../backend/features';
import { saveSharedGroupFile } from './groupFileSave';
import { selectAndSubmitGroupPdf } from './groupDocumentPick';
import { groupUploadRequest, MAX_FILE_BYTES, type DownloadableGroupFile } from './groupFileTransfer';
import { AudienceChoice, StudentOnlyBadge, type Audience } from '../account/AudienceChoice';
import { useStudentVerification } from '../account/verification';
import { localeTag, translateKnown, useLanguage } from '../i18n/LanguageProvider';
import type { MessageKey } from '../i18n/messages';
import { useRefreshOnReturn } from '../backend/dataEvents';
import { CityFilter } from '../ui/CityFilter';

// A message key, or text a file module produced itself ({ text }), translated at render.
type Msg = MessageKey | { text: string } | '';
/** Thrown inside this screen so a catch can show the translated message. */
class KeyedError extends Error { constructor(readonly key: MessageKey) { super(key); } }
const fromError = (err: unknown, fallback: MessageKey): Msg =>
  err instanceof KeyedError ? err.key : err instanceof Error ? { text: err.message } : fallback;

/** A stable per-group pseudonym, so members can tell authors apart without
 * exposing account ids or linking the same student across groups. */
function memberTag(groupId: string, authorId: string): string {
  let h = 0x811c9dc5;
  for (const ch of groupId + ':' + authorId) { h ^= ch.charCodeAt(0); h = Math.imul(h, 0x01000193) >>> 0; }
  return h.toString(16).padStart(8, '0').slice(0, 6).toUpperCase();
}

type Group = Database['public']['Tables']['student_groups']['Row'];
type GroupMessage = Database['public']['Tables']['student_group_messages']['Row'];
type GroupMember = Pick<Database['public']['Tables']['student_group_members']['Row'], 'user_id' | 'joined_at'>;
type GroupBan = Pick<Database['public']['Tables']['student_group_bans']['Row'], 'user_id' | 'banned_at'>;
type GroupFile = Pick<Database['public']['Tables']['student_group_files']['Row'],
  'id' | 'group_id' | 'uploader_id' | 'original_name' | 'media_type' | 'size_bytes' | 'status' | 'created_at'>;
const TOPICS = ['Study', 'University', 'Housing', 'Career', 'Travel', 'Culture', 'Hobbies', 'Other'] as const;
const PAGE = 24;
function escapedLike(value: string) { return value.replace(/[\\%_]/g, '\\$&'); }

function Action({ name, onPress, disabled = false, secondary = false, label }: {
  name: string; onPress: () => void; disabled?: boolean; secondary?: boolean; label?: string;
}) {
  return <Pressable
    accessibilityRole="button" accessibilityLabel={label ?? name}
    disabled={disabled} onPress={onPress}
    style={({ pressed }) => [styles.action, secondary && styles.actionSecondary, disabled && styles.disabled, pressed && styles.pressed]}
  ><Text style={[styles.actionText, secondary && styles.actionSecondaryText]}>{name}</Text></Pressable>;
}

function Field({ label, value, onChange, placeholder, maxLength, multiline = false }: {
  label: string; value: string; onChange: (v: string) => void; placeholder?: string; maxLength: number; multiline?: boolean;
}) {
  return <View style={styles.field}>
    <Text style={styles.fieldLabel}>{label}</Text>
    <TextInput accessibilityLabel={label} value={value} onChangeText={onChange}
      placeholder={placeholder} placeholderTextColor="#9399A9" maxLength={maxLength}
      multiline={multiline} style={[styles.input, multiline && styles.multiline]} />
  </View>;
}

export default function GroupWorkspace({ onAccount }: { onAccount: () => void }) {
  const { session, profile } = useAuth();
  const { t, language } = useLanguage();
  const msg = (m: Msg) => (typeof m === 'object' ? translateKnown(language, m.text) : m ? t(m) : '');
  const topicLabel = (topic: string) => (TOPICS as readonly string[]).includes(topic) ? t(`group.topic.${topic}` as MessageKey) : topic;
  const userId = session?.user.id;
  const [groups, setGroups] = useState<Group[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [memberIds, setMemberIds] = useState<string[]>([]);
  const [messages, setMessages] = useState<GroupMessage[]>([]);
  const [sharedFiles, setSharedFiles] = useState<GroupFile[]>([]);
  const [filesRevision, setFilesRevision] = useState(0);
  const [loadingFiles, setLoadingFiles] = useState(false);
  const [filesIssue, setFilesIssue] = useState<Msg>('');
  const [fileNotice, setFileNotice] = useState<Msg>('');
  const [downloadingFileId, setDownloadingFileId] = useState<string | null>(null);
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const [uploadingDocument, setUploadingDocument] = useState(false);
  const [confirmRemoveFileId, setConfirmRemoveFileId] = useState<string | null>(null);
  const [removingFileId, setRemovingFileId] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [city, setCity] = useState('');
  const [topic, setTopic] = useState('');
  const [pages, setPages] = useState(1);
  const [messagePages, setMessagePages] = useState(1);
  const [more, setMore] = useState(false);
  const [moreMessages, setMoreMessages] = useState(false);
  const [revision, setRevision] = useState(0);
  useRefreshOnReturn(() => setRevision(v => v + 1));
  const [messagesRevision, setMessagesRevision] = useState(0);
  const [loading, setLoading] = useState(true);
  const [loadingMessages, setLoadingMessages] = useState(false);
  const [issue, setIssue] = useState<Msg>('');
  const [messageIssue, setMessageIssue] = useState<Msg>('');
  const [actionIssue, setActionIssue] = useState<Msg>('');
  const [notice, setNotice] = useState<Msg>('');
  const [busy, setBusy] = useState(false);
  const [showCreate, setShowCreate] = useState(false);
  const [editing, setEditing] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [ownerMembers, setOwnerMembers] = useState<GroupMember[]>([]);
  const [ownerBans, setOwnerBans] = useState<GroupBan[]>([]);
  const [moderationRevision, setModerationRevision] = useState(0);
  const [moderationLoading, setModerationLoading] = useState(false);
  const [moderationIssue, setModerationIssue] = useState<Msg>('');
  const [confirmRemoveUser, setConfirmRemoveUser] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [groupCity, setGroupCity] = useState('');
  const [groupTopic, setGroupTopic] = useState<(typeof TOPICS)[number]>('Study');
  const [groupAudience, setGroupAudience] = useState<Audience>('members');
  const { verifiedStudent } = useStudentVerification(showCreate ? session : null);
  const [draft, setDraft] = useState('');
  const chosen = groups.find(group => group.id === selectedId);
  const joined = Boolean(selectedId && memberIds.includes(selectedId));
  const owner = Boolean(chosen && userId === chosen.owner_id);

  useEffect(() => { setPages(1); setSelectedId(null); }, [search, city, topic]);
  useEffect(() => {
    const ac = new AbortController();
    setLoading(true); setIssue('');
    const timer = setTimeout(() => { if (!ac.signal.aborted) { setIssue('group.loadSlow'); setLoading(false); ac.abort(); } }, 15000);
    async function load() {
      try {
        let query = supabase.from('student_groups')
          .select('id,owner_id,name,description,city,topic,created_at,updated_at,audience')
          .order('created_at', { ascending: false }).order('id')
          .range(0, pages * PAGE).abortSignal(ac.signal);
        if (search.trim()) query = query.ilike('name', `%${escapedLike(search.trim())}%`);
        if (city.trim()) query = query.ilike('city', `%${escapedLike(city.trim())}%`);
        if (topic) query = query.eq('topic', topic);
        const [data, membership] = await Promise.all([
          query,
          userId ? supabase.from('student_group_members').select('group_id').eq('user_id', userId).abortSignal(ac.signal)
            : Promise.resolve({ data: [], error: null }),
        ]);
        if (ac.signal.aborted) return;
        if (data.error || membership.error) { setIssue('group.loadFailed'); return; }
        const rows = data.data ?? [];
        setGroups(rows.slice(0, pages * PAGE));
        setMore(rows.length > pages * PAGE);
        setMemberIds((membership.data ?? []).map(row => row.group_id));
        setSelectedId(current => current && rows.some(g => g.id === current) ? current : null);
      } catch { if (!ac.signal.aborted) setIssue('group.loadFailed'); }
      finally { clearTimeout(timer); if (!ac.signal.aborted) setLoading(false); }
    }
    void load();
    return () => { clearTimeout(timer); ac.abort(); };
  }, [search, city, topic, pages, revision, userId]);

  useEffect(() => {
    setMessagePages(1); setMessages([]); setDraft(''); setMessageIssue('');
  }, [selectedId, userId]);

  // Only current members may discover group attachments; no anonymous or
  // cross-account cache. Off by default until trusted intake/download approval.
  useEffect(() => {
    setSharedFiles([]); setFilesIssue(''); setFileNotice(''); setConfirmRemoveFileId(null);
    if (!features.groupFiles || !selectedId || !joined || !userId) {
      setLoadingFiles(false); return;
    }
    const ac = new AbortController();
    setLoadingFiles(true);
    void Promise.resolve(supabase.from('student_group_files')
      .select('id,group_id,uploader_id,original_name,media_type,size_bytes,status,created_at')
      .eq('group_id',selectedId).order('created_at',{ascending:false})
      .limit(30).abortSignal(ac.signal))
      .then(({data,error}) => {
        if (ac.signal.aborted) return;
        if (error) { setFilesIssue('group.filesFailed'); return; }
        setSharedFiles(data ?? []);
      }).catch(() => { if (!ac.signal.aborted) setFilesIssue('group.filesFailed'); })
      .finally(() => { if (!ac.signal.aborted) setLoadingFiles(false); });
    return () => ac.abort();
  }, [selectedId, joined, userId, filesRevision]);
  useEffect(() => {
    if (!selectedId || !joined || !userId) { setMessages([]); setLoadingMessages(false); return; }
    const ac = new AbortController();
    setLoadingMessages(true); setMessageIssue('');
    const timer = setTimeout(() => { if (!ac.signal.aborted) { setMessageIssue('group.discussionSlow'); setLoadingMessages(false); ac.abort(); } }, 15000);
    void Promise.resolve(supabase.from('student_group_messages').select('id,group_id,author_id,body,created_at')
      .eq('group_id', selectedId).order('created_at', { ascending: false }).order('id', { ascending: false })
      .range(0, messagePages * PAGE).abortSignal(ac.signal)).then(({ data, error }) => {
        if (ac.signal.aborted) return;
        if (error) { setMessageIssue('group.discussionFailed'); setMessages([]); return; }
        setMoreMessages((data?.length ?? 0) > messagePages * PAGE);
        setMessages((data ?? []).slice(0, messagePages * PAGE).reverse());
      }).catch(() => { if (!ac.signal.aborted) setMessageIssue('group.discussionFailed'); })
      .finally(() => { clearTimeout(timer); if (!ac.signal.aborted) setLoadingMessages(false); });
    return () => { clearTimeout(timer); ac.abort(); };
  }, [selectedId, joined, userId, messagePages, messagesRevision]);

  // Membership records and ban list are owner-only; no private student profile
  // fields are requested. Clear cached moderator state when the group changes.
  useEffect(() => {
    setOwnerMembers([]); setOwnerBans([]); setModerationIssue('');
    setConfirmRemoveUser(null);
    if (!selectedId || !owner || !userId) { setModerationLoading(false); return; }
    const ac = new AbortController();
    setModerationLoading(true);
    void Promise.all([
      supabase.from('student_group_members').select('user_id,joined_at').eq('group_id', selectedId).abortSignal(ac.signal),
      supabase.from('student_group_bans').select('user_id,banned_at').eq('group_id', selectedId).abortSignal(ac.signal),
    ]).then(([members, bans]) => {
      if (ac.signal.aborted) return;
      if (members.error || bans.error) {
        setModerationIssue('group.moderationFailed');
        return;
      }
      setOwnerMembers(members.data ?? []);
      setOwnerBans(bans.data ?? []);
    }).catch(() => {
      if (!ac.signal.aborted) setModerationIssue('group.moderationFailed');
    }).finally(() => { if (!ac.signal.aborted) setModerationLoading(false); });
    return () => ac.abort();
  }, [selectedId, owner, userId, moderationRevision]);

  async function removeGroupMember(memberId: string) {
    if (!chosen || !owner || !userId || memberId === userId || confirmRemoveUser !== memberId || busy) return;
    setBusy(true); setActionIssue(''); setNotice('');
    try {
      const { error } = await supabase.rpc('remove_student_group_member', {
        p_group_id: chosen.id, p_user_id: memberId,
      });
      if (error) throw error;
      setNotice('group.memberRemoved');
      setConfirmRemoveUser(null); setModerationRevision(v => v + 1);
    } catch {
      setActionIssue('group.memberRemoveFailed');
    } finally { setBusy(false); }
  }

  async function restoreGroupMember(memberId: string) {
    if (!chosen || !owner || !userId || busy) return;
    setBusy(true); setActionIssue(''); setNotice('');
    try {
      const { error } = await supabase.rpc('restore_student_group_member', {
        p_group_id: chosen.id, p_user_id: memberId,
      });
      if (error) throw error;
      setNotice('group.accessRestored');
      setModerationRevision(v => v + 1);
    } catch {
      setActionIssue('group.restoreFailed');
    } finally { setBusy(false); }
  }

  function openCreate() {
    if (!userId || !profile) { onAccount(); return; }
    setName(''); setDescription(''); setGroupCity(profile.city?.trim() || ''); setGroupTopic('Study'); setGroupAudience('members');
    setActionIssue(''); setNotice(''); setShowCreate(true); setEditing(false);
  }
  function editGroup(group: Group) {
    setName(group.name); setDescription(group.description); setGroupCity(group.city);
    setGroupTopic(TOPICS.includes(group.topic as (typeof TOPICS)[number]) ? group.topic as (typeof TOPICS)[number] : 'Other');
    setActionIssue(''); setNotice(''); setEditing(true); setShowCreate(true);
  }
  function closeDetails() { setSelectedId(null); setConfirmDelete(false); setActionIssue(''); setNotice(''); }

  async function saveGroup() {
    if (busy || !userId || !profile) { onAccount(); return; }
    if (name.trim().length < 3 || groupCity.trim().length < 2 || description.length > 1000) {
      setActionIssue('group.nameCityRequired'); return;
    }
    setBusy(true); setActionIssue(''); setNotice('');
    try {
      if (editing && chosen && owner) {
        const { data, error } = await supabase.from('student_groups')
          .update({ name: name.trim(), description: description.trim(), city: groupCity.trim(), topic: groupTopic })
          .eq('id', chosen.id).eq('owner_id', userId).select('id').single();
        if (error || !data) throw error ?? new Error('Group update denied');
        setNotice('group.updated');
      } else if (!editing) {
        const groupArgs = { p_name: name.trim(), p_description: description.trim(), p_city: groupCity.trim(), p_topic: groupTopic };
        // A student-only group is created and narrowed in one server transaction.
        const { data, error } = groupAudience === 'verified_students'
          ? await supabase.rpc('create_student_group_for_audience', { p_audience: groupAudience, ...groupArgs })
          : await supabase.rpc('create_student_group', groupArgs);
        if (error || !data) throw error ?? new Error('Group creation unavailable');
        setSelectedId(data); setNotice('group.created');
      }
      setShowCreate(false); setRevision(n => n + 1);
    } catch (err) {
      setActionIssue(err instanceof Error && /limit reached/i.test(err.message)
        ? 'group.limitReached' : 'group.saveFailed');
    } finally { setBusy(false); }
  }

  async function changeMembership(join: boolean) {
    if (!chosen || busy) return;
    if (!userId || !profile) { onAccount(); return; }
    if (!join && owner) { setActionIssue('group.ownerCannotLeave'); return; }
    setBusy(true); setActionIssue(''); setNotice('');
    try {
      const result = join
        ? await supabase.from('student_group_members').insert({ group_id: chosen.id, user_id: userId })
        : await supabase.from('student_group_members').delete().eq('group_id', chosen.id).eq('user_id', userId);
      if (result.error) throw result.error;
      if (join) setMemberIds(ids => ids.includes(chosen.id) ? ids : [...ids, chosen.id]);
      else { setMemberIds(ids => ids.filter(id => id !== chosen.id)); setMessages([]); }
      setNotice(join ? 'group.joined' : 'group.left');
      setRevision(n => n + 1);
    } catch { setActionIssue(join ? 'group.joinFailed' : 'group.leaveFailed'); }
    finally { setBusy(false); }
  }

  async function sendMessage() {
    if (!userId || !chosen || !joined || !draft.trim() || busy) return;
    setBusy(true); setActionIssue(''); setNotice('');
    try {
      const { data, error } = await supabase.rpc('send_student_group_message', { p_group_id: chosen.id, p_body: draft.trim() });
      if (error || !data) throw error ?? new Error('Message not saved');
      setDraft(''); setMessagesRevision(v => v + 1);
    } catch { setActionIssue('group.sendFailed'); }
    finally { setBusy(false); }
  }

  async function deleteSharedFile(file: GroupFile) {
    if (!features.groupFiles || !userId || !chosen || file.group_id !== chosen.id ||
      (!owner && file.uploader_id !== userId) || removingFileId ||
      confirmRemoveFileId !== file.id) return;
    setRemovingFileId(file.id); setFilesIssue(''); setFileNotice('');
    try {
      const {data,error}=await supabase.rpc('delete_student_group_file',{p_file:file.id});
      if(error || data!==true)throw new KeyedError('group.fileDeleteFailed');
      setSharedFiles(current=>current.filter(entry=>entry.id!==file.id));
      setConfirmRemoveFileId(null);
      setFileNotice('group.fileRemoved');
      setFilesRevision(n=>n+1);
    } catch(err) {
      setFilesIssue(fromError(err, 'group.fileRemoveFailed'));
    } finally {
      setRemovingFileId(null);
    }
  }

  async function downloadSharedFile(file: GroupFile) {
    if (!features.groupFiles || !joined || !chosen || file.group_id !== chosen.id ||
      file.status !== 'approved' || downloadingFileId) return;
    setDownloadingFileId(file.id); setFilesIssue(''); setFileNotice('');
    try {
      const {data:{session: current}, error} = await supabase.auth.getSession();
      if (error || !current || current.user.id !== userId) throw new KeyedError('group.signInAgain');
      const apiUrl = process.env.EXPO_PUBLIC_SUPABASE_URL ?? '';
      const apiKey = process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? '';
      const message = await saveSharedGroupFile(
        file as DownloadableGroupFile, current.access_token, apiUrl, apiKey,
      );
      // The file module's own confirmation text (still English; see the status doc).
      setFileNotice({ text: message });
    } catch (err) {
      setFilesIssue(fromError(err, 'group.downloadFailed'));
    } finally { setDownloadingFileId(null); }
  }

  async function shareGroupPhoto() {
    if (!features.groupPhotoUploads || !chosen || !joined || !userId || uploadingPhoto) return;
    setFilesIssue(''); setFileNotice('');
    try {
      const pick = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'], quality: 1, allowsMultipleSelection: false, exif: false,
      });
      if (pick.canceled || !pick.assets.length) return;
      const asset = pick.assets[0];
      if (asset.fileSize && asset.fileSize > MAX_FILE_BYTES)
        throw new KeyedError('group.photoTooLarge');
      const {data:{session: current},error} = await supabase.auth.getSession();
      if (error || !current || current.user.id !== userId) throw new KeyedError('group.signInToShare');
      const {url,headers}=groupUploadRequest(chosen.id,current.access_token,
        process.env.EXPO_PUBLIC_SUPABASE_URL ?? '',
        process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? '');
      const body = new FormData();
      body.append('groupId',chosen.id);
      const filename = asset.fileName || 'student-photo.jpg';
      if (Platform.OS === 'web') {
        const imageResponse=await fetch(asset.uri);
        if (!imageResponse.ok) throw new KeyedError('group.photoReadFailed');
        body.append('file',await imageResponse.blob(),filename);
      } else {
        body.append('file',{
          uri:asset.uri,name:filename,type:asset.mimeType ?? 'image/jpeg',
        } as unknown as Blob);
      }
      setUploadingPhoto(true);
      const response=await fetch(url,{method:'POST',headers,body});
      if(!response.ok)throw new KeyedError('group.photoShareFailed');
      const json:unknown=await response.json();
      if (!json || typeof json !== 'object' || !('file' in json) ||
          typeof json.file !== 'object' || !json.file ||
          !('status' in json.file) || json.file.status !== 'approved')
        throw new KeyedError('group.photoPending');
      setFileNotice('group.photoShared');
      setFilesRevision(n=>n+1);
    } catch (err) {
      setFilesIssue(fromError(err, 'group.photoUnavailable'));
    } finally { setUploadingPhoto(false); }
  }

  async function shareGroupPdf() {
    if (!features.groupDocumentUploads || Platform.OS === 'web' || !chosen ||
      !joined || !userId || uploadingDocument || uploadingPhoto) return;
    setFilesIssue(''); setFileNotice('');
    setUploadingDocument(true);
    try {
      const {data:{session:current},error}=await supabase.auth.getSession();
      if(error || !current || current.user.id!==userId) throw new KeyedError('group.signInToUpload');
      const status=await selectAndSubmitGroupPdf(
        chosen.id,current.access_token,
        process.env.EXPO_PUBLIC_SUPABASE_URL ?? '',
        process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? '',
      );
      if(status==='cancelled')return;
      setFileNotice('group.pdfQuarantined');
      setFilesRevision(n=>n+1);
    } catch(err) {
      setFilesIssue(fromError(err, 'group.pdfUnavailable'));
    } finally { setUploadingDocument(false); }
  }

  async function removeMessage(item: GroupMessage) {
    if (!userId || !(owner || item.author_id === userId) || busy) return;
    setBusy(true); setActionIssue('');
    const { error } = await supabase.from('student_group_messages').delete().eq('id', item.id).eq('group_id', item.group_id);
    if (error) setActionIssue('group.messageRemoveFailed');
    else setMessagesRevision(v => v + 1);
    setBusy(false);
  }

  async function deleteGroup() {
    if (!chosen || !owner || !userId || !confirmDelete || busy) return;
    setBusy(true); setActionIssue('');
    const { data, error } = await supabase.from('student_groups').delete()
      .eq('id', chosen.id).eq('owner_id', userId).select('id').single();
    if (error || !data) { setActionIssue('group.deleteFailed'); setBusy(false); return; }
    closeDetails(); setRevision(v => v + 1); setBusy(false);
  }

  return <View style={styles.root}>
    <View style={styles.topRow}>
      <View style={styles.intro}>
        <Text style={styles.title}>{t('group.title')}</Text>
        <Text style={styles.muted}>{t('group.intro')}</Text>
      </View>
      <Action name={t('group.create')} onPress={openCreate} />
    </View>
    {actionIssue ? <Text accessibilityRole="alert" style={styles.issue}>{msg(actionIssue)}</Text> : null}
    {notice ? <Text accessibilityLiveRegion="polite" style={styles.success}>{msg(notice)}</Text> : null}
    {showCreate ? <View style={styles.panel}>
      <Text style={styles.subtitle}>{t(editing ? 'group.editTitle' : 'group.startTitle')}</Text>
      <Field label={t('group.name')} value={name} onChange={setName} maxLength={80} placeholder={t('group.namePlaceholder')} />
      <Field label={t('group.description')} value={description} onChange={setDescription} maxLength={1000} multiline placeholder={t('group.descriptionPlaceholder')} />
      <Field label={t('group.city')} value={groupCity} onChange={setGroupCity} maxLength={120} />
      <Text style={styles.fieldLabel}>{t('group.topicLabel')}</Text>
      <View style={styles.topics}>{TOPICS.map(value => <Pressable key={value} accessibilityRole="button" accessibilityLabel={t('group.topicChoose', { topic: topicLabel(value) })}
        accessibilityState={{ selected: groupTopic === value }} onPress={() => setGroupTopic(value)}
        style={[styles.topic, groupTopic === value && styles.topicActive]}><Text style={groupTopic === value ? styles.topicSelectedText : styles.topicText}>{topicLabel(value)}</Text></Pressable>)}</View>
      {!editing ? <AudienceChoice value={groupAudience} onChange={setGroupAudience} disabled={busy} verifiedStudent={verifiedStudent} /> : null}
      <View style={styles.actions}>
        <Action name={t(editing ? 'group.saveChanges' : 'group.publish')} disabled={busy} onPress={() => void saveGroup()} />
        <Action name={t('group.cancelForm')} secondary disabled={busy} onPress={() => { setShowCreate(false); setActionIssue(''); }} />
      </View>
      {!editing ? <Text style={styles.muted}>{t('group.visibilityInfo')}</Text> : null}
    </View> : null}
    {chosen ? <View style={styles.panel}>
      <Action name={t('group.back')} secondary onPress={closeDetails} />
      <Text style={styles.title}>{chosen.name}</Text>
      <Text style={styles.meta}>{topicLabel(chosen.topic)} · {chosen.city}</Text>
      <StudentOnlyBadge audience={(chosen as { audience?: string }).audience} />
      <Text style={styles.body}>{chosen.description || t('group.noDescription')}</Text>
      <View style={styles.actions}>
        {owner ? <>
          <Text style={styles.ownerLabel}>{t('group.youCreated')}</Text>
          <Action name={t('group.edit')} secondary onPress={() => editGroup(chosen)} />
          <View style={styles.moderationPanel}>
            <Text style={styles.subtitle}>{t('group.moderation')}</Text>
            <Text style={styles.muted}>{t('group.moderationInfo')}</Text>
            <Action name={t('group.refreshMembers')} secondary disabled={busy} onPress={() => setModerationRevision(v => v + 1)} />
            {moderationLoading ? <ActivityIndicator accessibilityLabel={t('group.loadingMembers')} /> : null}
            {moderationIssue ? <Text accessibilityRole="alert" style={styles.issue}>{msg(moderationIssue)}</Text> : null}
            {moderationIssue ? <Action name={t('group.retryModeration')} secondary onPress={() => setModerationRevision(v => v + 1)} /> : null}
            {!moderationIssue && !moderationLoading ? <>
              {ownerMembers.filter(member => member.user_id !== userId).length === 0
                ? <Text style={styles.muted}>{t('group.noOtherMembers')}</Text> : null}
              {ownerMembers.filter(member => member.user_id !== userId).map(member =>
                <View key={member.user_id} style={styles.moderationRow}>
                  <Text style={styles.muted}>{t('group.studentTag', { tag: member.user_id.slice(0, 8) })}</Text>
                  {confirmRemoveUser === member.user_id ? <>
                    <Text style={styles.issue}>{t('group.removeQ')}</Text>
                    <Action name={t('group.confirmRemove')} label={t('group.confirmRemoveLabel', { who: t('group.studentTag', { tag: member.user_id.slice(0, 8) }) })}
                      disabled={busy} onPress={() => void removeGroupMember(member.user_id)} />
                    <Action name={t('group.cancelRemove')} secondary
                      onPress={() => setConfirmRemoveUser(null)} />
                  </> : <Action name={t('group.remove')} label={t('group.removeLabel', { who: t('group.studentTag', { tag: member.user_id.slice(0, 8) }) })}
                    secondary disabled={busy} onPress={() => setConfirmRemoveUser(member.user_id)} />}
                </View>)}
              {ownerBans.length ? <Text style={styles.subtitle}>{t('group.removed')}</Text> : null}
              {ownerBans.map(ban => <View key={ban.user_id} style={styles.moderationRow}>
                <Text style={styles.muted}>{t('group.bannedTag', { tag: ban.user_id.slice(0, 8) })}</Text>
                <Action name={t('group.restore')} label={t('group.restoreLabel', { who: t('group.studentTag', { tag: ban.user_id.slice(0, 8) }) })}
                  secondary disabled={busy} onPress={() => void restoreGroupMember(ban.user_id)} />
              </View>)}
            </> : null}
          </View>
          {confirmDelete ? <>
            <Text style={styles.issue}>{t('group.deleteWarning')}</Text>
            <Action name={t('group.confirmDelete')} disabled={busy} onPress={() => void deleteGroup()} />
            <Action name={t('group.cancelDelete')} secondary onPress={() => setConfirmDelete(false)} />
          </> : <Action name={t('group.delete')} secondary onPress={() => setConfirmDelete(true)} />}
        </> : joined ? <Action name={t('group.leave')} secondary disabled={busy} onPress={() => void changeMembership(false)} />
          : <Action name={t(userId ? 'group.join' : 'group.signInToJoin')} disabled={busy} onPress={() => void changeMembership(true)} />}
      </View>
      <Text style={styles.muted}>{t('group.openInfo')}</Text>
      {features.groupFiles && joined && userId ? <View testID="group-shared-files" style={styles.moderationPanel}>
        <Text style={styles.subtitle}>{t('group.files')}</Text>
        <Text style={styles.muted}>{t('group.filesInfo')}</Text>
        {features.groupPhotoUploads ? <Action name={t(uploadingPhoto ? 'group.processingPhoto' : 'group.sharePhoto')}
          disabled={uploadingPhoto || uploadingDocument || !!downloadingFileId}
          onPress={() => void shareGroupPhoto()} /> : null}
        {features.groupDocumentUploads && Platform.OS !== 'web' ?
          <Action name={t(uploadingDocument ? 'group.submittingPdf' : 'group.uploadPdf')}
            disabled={uploadingDocument || uploadingPhoto || !!downloadingFileId}
            onPress={() => void shareGroupPdf()} /> : null}
        {loadingFiles ? <ActivityIndicator accessibilityLabel={t('group.loadingFiles')} /> : null}
        {filesIssue ? <Text accessibilityRole="alert" style={styles.issue}>{msg(filesIssue)}</Text> : null}
        {fileNotice ? <Text accessibilityLiveRegion="polite" style={styles.success}>{msg(fileNotice)}</Text> : null}
        {!loadingFiles && !filesIssue && !sharedFiles.length ?
          <Text style={styles.muted}>{t('group.noFiles')}</Text> : null}
        {sharedFiles.map(file => <View key={file.id} testID="group-shared-file" style={styles.message}>
          <View style={styles.messageBody}>
            <Text style={styles.messageAuthor}>{file.original_name}</Text>
            <Text style={styles.muted}>{Math.ceil(file.size_bytes/1024).toLocaleString(localeTag(language))} KB · {t(file.media_type === 'application/pdf' ? 'group.pdf' : 'group.image')}
              {file.status === 'pending_review' ? t('group.waitingReview') : ''}
            </Text>
          </View>
          {file.status === 'approved' ?
            <Action name={t('group.download')} label={t('group.downloadLabel', { name: file.original_name })} disabled={!!downloadingFileId || !!removingFileId}
              onPress={() => void downloadSharedFile(file)} /> : null}
          {owner || file.uploader_id === userId ?
            (confirmRemoveFileId === file.id ?
              <View style={styles.actions}>
                <Action name={t('group.confirmRemoveFile')} label={t('group.confirmRemoveFileLabel', { name: file.original_name })}
                  disabled={!!removingFileId || !!downloadingFileId || uploadingPhoto || uploadingDocument}
                  onPress={() => void deleteSharedFile(file)} />
                <Action name={t('group.cancelRemoveFile')} secondary
                  onPress={() => setConfirmRemoveFileId(null)} />
              </View> :
              <Action name={t('group.removeFile')} secondary label={t('group.removeFileLabel', { name: file.original_name })}
                disabled={!!removingFileId || !!downloadingFileId || uploadingPhoto || uploadingDocument}
                onPress={() => setConfirmRemoveFileId(file.id)} />) : null}
        </View>)}
        <Action name={t('group.refreshFiles')} secondary onPress={() => setFilesRevision(n => n+1)} />
      </View> : null}
      <Text style={styles.subtitle}>{t('group.discussion')}</Text>
      {!userId ? <Text style={styles.muted}>{t('group.signInToDiscuss')}</Text>
        : !joined ? <Text style={styles.muted}>{t('group.joinToRead')}</Text>
          : <>
            {loadingMessages ? <ActivityIndicator accessibilityLabel={t('group.loadingDiscussion')} /> : null}
            {messageIssue ? <View style={styles.panel}><Text accessibilityRole="alert" style={styles.issue}>{msg(messageIssue)}</Text><Action name={t('group.retryDiscussion')} onPress={() => setMessagesRevision(v => v + 1)} /></View> : null}
            {!loadingMessages && !messageIssue && !messages.length ? <Text style={styles.muted}>{t('group.noMessages')}</Text> : null}
            {messages.map(m => { const author = m.author_id === userId ? t('group.you') : m.author_id === chosen.owner_id ? t('group.creator') : t('group.memberTag', { tag: memberTag(chosen.id, m.author_id) }); return <View key={m.id} testID="student-group-message" style={styles.message}>
              <View style={styles.messageBody}>
                <Text style={styles.messageAuthor}>{author}</Text>
                <Text style={styles.body}>{m.body}</Text>
                <Text style={styles.muted}>{new Date(m.created_at).toLocaleString(localeTag(language))}</Text>
              </View>
              {owner || m.author_id === userId ? <Action name={t('group.removeMessage')} label={t('group.removeMessageLabel', { who: author })} secondary disabled={busy} onPress={() => void removeMessage(m)} /> : null}
              {owner && m.author_id !== userId ? (confirmRemoveUser === m.author_id
                ? <><Action name={t('group.confirmRemoveAuthor')} label={t('group.confirmRemoveAuthorLabel', { who: author })} disabled={busy} onPress={() => void removeGroupMember(m.author_id)} /><Action name={t('group.cancel')} secondary onPress={() => setConfirmRemoveUser(null)} /></>
                : <Action name={t('group.removeAuthor')} label={t('group.removeAuthorLabel', { who: author })} secondary disabled={busy} onPress={() => setConfirmRemoveUser(m.author_id)} />) : null}
              {m.author_id !== userId ? <ReportButton kind="group_message" targetId={m.id} compact /> : null}
            </View>; })}
            {moreMessages ? <Action name={t('group.older')} secondary onPress={() => setMessagePages(v => v + 1)} /> : null}
            <Field label={t('group.messageField')} value={draft} onChange={setDraft} maxLength={1000} multiline placeholder={t('group.messagePlaceholder')} />
            <Action name={t('group.send')} disabled={busy || !draft.trim()} onPress={() => void sendMessage()} />
            <Action name={t('group.refreshDiscussion')} secondary onPress={() => setMessagesRevision(v => v + 1)} />
          </>}
    </View> : <>
      <View style={styles.filters}>
        <Field label={t('group.search')} value={search} onChange={setSearch} maxLength={100} placeholder={t('group.searchPlaceholder')} />
        <CityFilter value={city} onChange={setCity} accessibilityLabel={t('group.cityFilter')} />
        <View style={styles.field}>
          <Text style={styles.fieldLabel}>{t('group.topicFilter')}</Text>
          <View style={styles.topics}>
            <Pressable accessibilityRole="button" accessibilityLabel={t('group.topicAllLabel')} accessibilityState={{ selected: !topic }} onPress={() => setTopic('')} style={[styles.topic, !topic && styles.topicActive]}><Text style={!topic ? styles.topicSelectedText : styles.topicText}>{t('group.topicAll')}</Text></Pressable>
            {TOPICS.map(value => <Pressable key={value} accessibilityRole="button" accessibilityLabel={t('group.filterTopic', { topic: topicLabel(value) })} accessibilityState={{ selected: topic === value }} onPress={() => setTopic(value)}
              style={[styles.topic, topic === value && styles.topicActive]}><Text style={topic === value ? styles.topicSelectedText : styles.topicText}>{topicLabel(value)}</Text></Pressable>)}
          </View>
        </View>
      </View>
      {loading ? <ActivityIndicator accessibilityLabel={t('group.loading')} /> : issue
        ? <View style={styles.panel}><Text accessibilityRole="alert" style={styles.issue}>{msg(issue)}</Text><Action name={t('group.retry')} onPress={() => setRevision(v => v + 1)} /></View>
        : !groups.length ? <View style={styles.panel}><Text style={styles.subtitle}>{t('group.empty')}</Text>
          <Text style={styles.muted}>{t('group.emptyHint')}</Text></View>
          : <View style={styles.groupGrid}>{groups.map(g => <Pressable key={g.id} accessibilityRole="button"
            accessibilityLabel={t('group.open', { name: g.name })} onPress={() => { setSelectedId(g.id); setConfirmDelete(false); setNotice(''); setActionIssue(''); }}
            style={({ pressed }) => [styles.groupCard, pressed && styles.pressed]}>
            <Text style={styles.subtitle}>{g.name}</Text>
            <Text style={styles.meta}>{topicLabel(g.topic)} · {g.city}</Text>
            <Text numberOfLines={3} style={styles.body}>{g.description || t('group.publicDefault')}</Text>
            <Text style={styles.linkText}>{t(g.owner_id === userId ? 'group.yours' : memberIds.includes(g.id) ? 'group.joinedBadge' : 'group.view')} →</Text>
          </Pressable>)}</View>}
      {more ? <Action name={t('group.loadMore')} secondary onPress={() => setPages(v => v + 1)} /> : null}
    </>}
  </View>;
}

const styles = StyleSheet.create({
  root: { gap: 16, width: '100%' },
  topRow: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: 14 },
  intro: { flex: 1, minWidth: 200, gap: 5 },
  title: { color: '#11162F', fontSize: 24, fontWeight: '900' },
  subtitle: { color: '#11162F', fontSize: 17, fontWeight: '900' },
  muted: { color: '#555C72', fontSize: 13, lineHeight: 19 },
  meta: { color: '#5B34E6', fontSize: 13, fontWeight: '800' },
  body: { color: '#252B4A', fontSize: 14, lineHeight: 21 },
  panel: { backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: '#E9EAF1', borderRadius: 20, padding: 19, gap: 14 },
  filters: { backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: '#E9EAF1', borderRadius: 17, padding: 14, gap: 12 },
  groupGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
  groupCard: { flexGrow: 1, flexBasis: 230, maxWidth: 480, minHeight: 146, backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: '#E9EAF1', borderRadius: 18, padding: 17, gap: 8 },
  linkText: { color: '#5B34E6', fontSize: 14, fontWeight: '900' },
  field: { flexGrow: 1, gap: 6 },
  fieldLabel: { fontSize: 12, color: '#252B4A', fontWeight: '800' },
  input: { borderWidth: 1, borderColor: '#D9DAE6', borderRadius: 12, backgroundColor: '#FAFAFD', color: '#11162F', padding: 12, minHeight: 48, fontSize: 15 },
  multiline: { minHeight: 80, textAlignVertical: 'top' },
  topics: { flexDirection: 'row', flexWrap: 'wrap', gap: 7 },
  topic: { borderWidth: 1, borderColor: '#E5E2F5', backgroundColor: '#F6F6FB', borderRadius: 999, paddingHorizontal: 14, minHeight: 44, minWidth: 44, justifyContent: 'center' },
  topicActive: { borderColor: '#7048FF', backgroundColor: '#EEE9FF' },
  topicText: { color: '#555C72', fontSize: 12, fontWeight: '800' },
  topicSelectedText: { color: '#5B34E6', fontSize: 13, fontWeight: '900' },
  action: { minHeight: 44, backgroundColor: '#7048FF', borderRadius: 11, alignSelf: 'flex-start', paddingHorizontal: 15, paddingVertical: 11, justifyContent: 'center' },
  actionSecondary: { backgroundColor: '#EEE9FF' },
  actionText: { color: '#FFFFFF', fontSize: 12, fontWeight: '800' },
  actionSecondaryText: { color: '#5B34E6' },
  actions: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 9 },
  ownerLabel: { color: '#1B8E65', fontSize: 12, fontWeight: '800' },
  moderationPanel: { borderWidth: 1, borderColor: '#E4E4F4', borderRadius: 15, padding: 13, gap: 9 },
  moderationRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8, paddingVertical: 8, borderTopWidth: 1, borderTopColor: '#EDEDF6' },
  disabled: { opacity: 0.45 },
  pressed: { opacity: 0.72 },
  message: { borderWidth: 1, borderColor: '#E9EAF1', backgroundColor: '#FAFAFD', borderRadius: 14, padding: 12, flexDirection: 'row', alignItems: 'flex-start', gap: 10 },
  messageBody: { flex: 1, minWidth: 0, gap: 4 },
  messageAuthor: { color: '#11162F', fontWeight: '900', fontSize: 12 },
  issue: { color: '#9A213B', fontWeight: '800', fontSize: 12 },
  success: { color: '#197B56', fontWeight: '800', fontSize: 12 },
});
