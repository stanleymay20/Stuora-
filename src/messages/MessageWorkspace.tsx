import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, AppState, BackHandler, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, useWindowDimensions, View } from 'react-native';
import { useAuth } from '../account/AuthProvider';
import { supabase } from '../backend/supabase';
import { Icon } from '../ui/Brand';
import { EditorialImage } from '../ui/EditorialImage';
import ReportButton from '../moderation/ReportButton';
import { localeTag, useLanguage } from '../i18n/LanguageProvider';
import type { MessageKey } from '../i18n/messages';
import { useRefreshOnReturn } from '../backend/dataEvents';

type SafetyState = { closed: boolean; blocked_by_me: boolean; other_member_left: boolean };
const POLL_MS = 20000;
// Review of #153: the open chat is live, but a NEW conversation only shows up in the list. While the
// inbox is open and the app is in the foreground, the list is checked silently at this interval.
// One small read (at most 50 ids) per member per interval; nothing while in the background.
export const LIST_CHECK_MS = 30000;

type Conversation = { id: string; title: string; created_at: string };
type Message = { id: string; conversation_id: string; sender_id: string; body: string; created_at: string };
const MESSAGES_PAGE_SIZE = 50;

function Button({ title, onPress, disabled = false, quiet = false }: { title: string; onPress: () => void; disabled?: boolean; quiet?: boolean }) {
  return <Pressable accessibilityRole="button" accessibilityLabel={title} disabled={disabled} onPress={onPress} style={({ pressed }) => [s.button, quiet && s.buttonQuiet, disabled && s.disabled, pressed && s.pressed]}><Text style={[s.buttonText, quiet && s.buttonTextQuiet]}>{title}</Text></Pressable>;
}

export default function MessageWorkspace({ onAccount, preferredConversationId }: { onAccount: () => void; preferredConversationId?: string | null }) {
  const { session, profile, profileLoading, initializing, error: profileError } = useAuth();
  const { t, language } = useLanguage();
  const { width } = useWindowDimensions();
  const isDesktop = width >= 760;
  const userId = session?.user.id;
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const consumedPreferredId = useRef<string | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [draft, setDraft] = useState('');
  const [loadingThreads, setLoadingThreads] = useState(false);
  const [loadingMessages, setLoadingMessages] = useState(false);
  const [sending, setSending] = useState(false);
  const [messagePages, setMessagePages] = useState(1);
  const [hasOlderMessages, setHasOlderMessages] = useState(false);
  // Message keys ('' when none), translated at render so they follow a language switch.
  const [threadIssue, setThreadIssue] = useState<MessageKey | ''>('');
  const [messageIssue, setMessageIssue] = useState<MessageKey | ''>('');
  const [sendIssue, setSendIssue] = useState<MessageKey | ''>('');
  const [revision, setRevision] = useState(0);
  // No manual refresh: the open conversation is live (Realtime, polling fallback); the list reloads on
  // return and is checked silently every LIST_CHECK_MS while the inbox is open in the foreground.
  useRefreshOnReturn(() => setRevision(value => value + 1));
  const [listTick, setListTick] = useState(0);
  const silentList = useRef(false);
  const [liveTick, setLiveTick] = useState(0);
  const silentReload = useRef(false);
  const [safety, setSafety] = useState<SafetyState | null>(null);
  const [safetyBusy, setSafetyBusy] = useState(false);
  const [safetyTick, setSafetyTick] = useState(0);
  const selected = useMemo(() => conversations.find(item => item.id === selectedId) ?? null, [conversations, selectedId]);
  // Phones show either the conversation list or one conversation, never both squeezed together.
  const [chatOpen, setChatOpen] = useState(Boolean(preferredConversationId));
  const openConversation = (id: string) => { setSelectedId(id); setChatOpen(true); };
  useEffect(() => {
    if (Platform.OS === 'web' || isDesktop || !chatOpen) return;
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => { setChatOpen(false); return true; });
    return () => subscription.remove();
  }, [isDesktop, chatOpen]);
  // Ignore late send completions after a conversation or account switch.
  const activeChat = useRef({ selectedId, userId });
  activeChat.current = { selectedId, userId };

  useEffect(() => {
    if (!userId || !profile) return;
    const timer = setInterval(() => {
      if (AppState.currentState !== 'active') return;
      silentList.current = true;
      setListTick(value => value + 1);
    }, LIST_CHECK_MS);
    return () => clearInterval(timer);
  }, [userId, profile]);

  useEffect(() => {
    if (!userId || !profile) { setConversations([]); setSelectedId(null); return; }
    const ac = new AbortController();
    // A silent check shows no spinner, and a failed one keeps the current list (no error banner).
    const quiet = silentList.current;
    silentList.current = false;
    if (!quiet) { setLoadingThreads(true); setThreadIssue(''); }
    // Completion always clears the spinner: a silent check may have replaced a visible load in flight.
    const timeout = setTimeout(() => { if (!quiet) setThreadIssue('msg.threadsFailed'); setLoadingThreads(false); ac.abort(); }, 15000);
    const query = supabase.from('conversations').select('id,title,created_at').order('created_at', { ascending: false }).order('id').limit(50).abortSignal(ac.signal);
    void Promise.resolve(query).then(({ data, error }) => {
      if (ac.signal.aborted) return;
      if (error) { if (!quiet) setThreadIssue('msg.threadsFailed'); }
      else {
        const rows = (data ?? []) as Conversation[];
        setConversations(rows);
        // Honor the listing handoff once. Subsequent send/refresh must not override a thread manually selected by the student.
        const applyHandoff = Boolean(preferredConversationId && consumedPreferredId.current !== preferredConversationId);
        if (applyHandoff) { consumedPreferredId.current = preferredConversationId!; setChatOpen(true); }
        setSelectedId(current => applyHandoff ? (rows.some(row => row.id === preferredConversationId) ? preferredConversationId! : null) : current && rows.some(row => row.id === current) ? current : rows[0]?.id ?? null);
      }
      setLoadingThreads(false);
    }).catch(() => { if (!ac.signal.aborted) { if (!quiet) setThreadIssue('msg.threadsFailed'); setLoadingThreads(false); } }).finally(() => clearTimeout(timeout));
    return () => { clearTimeout(timeout); ac.abort(); };
  }, [userId, profile, revision, listTick, preferredConversationId]);

  // Never reuse unsent text from another conversation or show the previous member's messages.
  useEffect(() => { setDraft(''); setMessages([]); setMessagePages(1); setHasOlderMessages(false); setMessageIssue(''); setSendIssue(''); }, [selectedId, userId]);

  // Gen-3 audit D-07: closed-thread state and blocking for the open conversation.
  useEffect(() => {
    setSafety(null);
    if (!selectedId || !userId) return;
    let alive = true;
    void supabase.rpc('conversation_safety_state', { p_conversation: selectedId }).then(({ data, error }) => {
      if (alive && !error && data && typeof data === 'object') setSafety(data as SafetyState);
    }, () => { /* Unknown state: the server still enforces closure and blocks. */ });
    return () => { alive = false; };
  }, [selectedId, userId, revision, safetyTick]);

  // Live updates: Realtime (RLS-filtered) with a polling fallback.
  useEffect(() => {
    if (!selectedId || !userId) return;
    let subscribed = false;
    const bump = () => { silentReload.current = true; setLiveTick(v => v + 1); };
    const channel = supabase.channel(`messages:${selectedId}`)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'messages', filter: `conversation_id=eq.${selectedId}` }, bump)
      .subscribe(status => { subscribed = status === 'SUBSCRIBED'; });
    const poll = setInterval(() => { if (!subscribed) bump(); }, POLL_MS);
    return () => { clearInterval(poll); void supabase.removeChannel(channel); };
  }, [selectedId, userId]);

  useEffect(() => {
    if (!selectedId || !userId) { setMessages([]); setHasOlderMessages(false); return; }
    const ac = new AbortController();
    const quiet = silentReload.current;
    silentReload.current = false;
    if (!quiet) setLoadingMessages(true);
    setMessageIssue('');
    const timeout = setTimeout(() => { setMessageIssue('msg.messagesFailed'); setLoadingMessages(false); ac.abort(); }, 15000);
    // Fetch the NEWEST messages, then display them chronologically. Older messages are explicitly pageable.
    const pageLimit = messagePages * MESSAGES_PAGE_SIZE;
    const query = supabase.from('messages').select('id,conversation_id,sender_id,body,created_at').eq('conversation_id', selectedId)
      .order('created_at', { ascending: false }).order('id', { ascending: false })
      .range(0, pageLimit).abortSignal(ac.signal);
    void Promise.resolve(query).then(({ data, error }) => {
      if (ac.signal.aborted) return;
      if (error) {
        setMessages([]); setHasOlderMessages(false);
        setMessageIssue('msg.messagesFailed');
      } else {
        const recent = (data ?? []) as Message[];
        setHasOlderMessages(recent.length > pageLimit);
        setMessages(recent.slice(0, pageLimit).reverse());
      }
      setLoadingMessages(false);
    }).catch(() => { if (!ac.signal.aborted) { setMessageIssue('msg.messagesFailed'); setLoadingMessages(false); } }).finally(() => clearTimeout(timeout));
    return () => { clearTimeout(timeout); ac.abort(); };
  }, [selectedId, userId, revision, messagePages, liveTick]);

  async function send() {
    if (sending) return;
    const body = draft.trim();
    setSendIssue('');
    if (!userId || !selectedId || !body) return;
    if (body.length > 4000) return setSendIssue('msg.tooLong');
    const sendingTo = selectedId;
    const sendingAs = userId;
    setSending(true);
    try {
      const { error } = await supabase.from('messages').insert({ conversation_id: sendingTo, sender_id: sendingAs, body });
      if (error) {
        if (activeChat.current.selectedId === sendingTo) {
          if (error.code === '42501') { setSafetyTick(v => v + 1); setSendIssue('msg.notAllowed'); return; }
          if (error.code === 'P0001') { setSendIssue('msg.tooFast'); return; }
        }
        throw error;
      }
      if (activeChat.current.selectedId === sendingTo && activeChat.current.userId === sendingAs) {
        setDraft(current => current.trim() === body ? '' : current);
        setRevision(value => value + 1);
      }
    } catch {
      if (activeChat.current.selectedId === sendingTo && activeChat.current.userId === sendingAs) {
        setSendIssue('msg.sendFailed');
      }
    } finally { setSending(false); }
  }

  async function toggleBlock() {
    if (!selectedId || !safety || safetyBusy) return;
    setSafetyBusy(true);
    const next = !safety.blocked_by_me;
    const { error } = await supabase.rpc('set_conversation_block', { p_conversation: selectedId, p_block: next });
    setSafetyBusy(false);
    if (error) { setSendIssue(next ? 'msg.blockFailed' : 'msg.unblockFailed'); return; }
    setSafety({ ...safety, blocked_by_me: next });
  }
  const composerLocked = !!safety && (safety.closed || safety.other_member_left);

  if (initializing || profileLoading) return <View style={s.center}><ActivityIndicator accessibilityLabel={t('msg.loadAccount')} /></View>;
  if (!session || !profile || profileError) return <View style={s.page}><Text accessibilityRole="header" aria-level={1} style={s.pageTitle}>{t('msg.title')}</Text><View style={s.empty}><Icon name="messages" size={42} color="#7048FF" /><Text style={s.emptyTitle}>{t('msg.signInTitle')}</Text><Text style={s.muted}>{t('msg.signInBody')}</Text><Button title={t('msg.openAccount')} onPress={onAccount} /></View></View>;

  const showChat = isDesktop || (chatOpen && (!!selected || (!!preferredConversationId && !loadingThreads)));
  const showList = isDesktop || !showChat;
  return <View style={[s.page, !isDesktop && s.pageMobile]}>
    {showList ? <View style={s.header}><View style={s.headerCopy}><Text accessibilityRole="header" aria-level={1} style={[s.pageTitle, !isDesktop && s.pageTitleMobile]}>{t('msg.title')}</Text><Text style={s.muted}>{t('msg.subtitle')}</Text></View></View> : null}
    <View style={[s.shell, !isDesktop && s.shellMobile]}>
      {showList ? <View style={[s.threadPane, !isDesktop && s.threadPaneMobile]}>
        {loadingThreads ? <ActivityIndicator accessibilityLabel={t('msg.loadingThreads')} /> : threadIssue ? <View style={s.stack}><Text accessibilityRole="alert" style={s.error}>{t(threadIssue as MessageKey)}</Text><Button title={t('msg.retryThreads')} onPress={() => setRevision(value => value + 1)} /></View> : !conversations.length ? <View style={s.emptyCompact}><EditorialImage kind="EmptyMessages" style={s.emptyImage} cover={false} label={t('msg.emptyImage')} /><Text style={s.emptyTitle}>{t('msg.emptyTitle')}</Text><Text style={s.muted}>{t('msg.emptyBody')}</Text></View> : <ScrollView contentContainerStyle={s.threadList}>{conversations.map(item => <Pressable key={item.id} accessibilityRole="button" accessibilityLabel={t('msg.openThread', { title: item.title || t('msg.fallbackTitle') })} onPress={() => openConversation(item.id)} style={[s.thread, isDesktop && item.id === selectedId && s.threadActive]}><View style={s.threadIcon}><Icon name="messages" size={20} color="#7048FF" /></View><View style={s.threadCopy}><Text numberOfLines={1} style={s.threadTitle}>{item.title || t('msg.fallbackTitle')}</Text><Text style={s.threadDate}>{new Date(item.created_at).toLocaleDateString(localeTag(language))}</Text></View></Pressable>)}</ScrollView>}
      </View> : null}
      {showChat ? <View style={[s.conversationPane, !isDesktop && s.conversationPaneMobile]}>
        {!selected ? <View style={s.empty}>{!isDesktop ? <Button quiet title={t('msg.back')} onPress={() => setChatOpen(false)} /> : null}<Text style={s.muted}>{t(preferredConversationId && !loadingThreads ? 'msg.inaccessible' : 'msg.select')}</Text></View> : <>
          <View style={s.conversationHeader}>{!isDesktop ? <Pressable accessibilityRole="button" accessibilityLabel={t('msg.back')} onPress={() => setChatOpen(false)} style={({ pressed }) => [s.backButton, pressed && s.pressed]}><Icon name="back" size={22} color="#5B34E6" /></Pressable> : <Icon name="messages" size={22} color="#7048FF" />}<View style={s.headerCopy}><Text numberOfLines={1} style={s.conversationTitle}>{selected.title || t('msg.fallbackTitle')}</Text><Text style={s.threadDate}>{t('msg.private')}</Text></View>
            {safety && !safety.other_member_left ? <View style={s.headerActions}>
              <Pressable accessibilityRole="button" accessibilityLabel={t(safety.blocked_by_me ? 'msg.unblockLabel' : 'msg.blockLabel')} disabled={safetyBusy} onPress={() => void toggleBlock()} style={s.safetyButton}><Text style={s.safetyText}>{t(safety.blocked_by_me ? 'msg.unblock' : 'msg.block')}</Text></Pressable>
            </View> : null}
          </View>
          {safety?.closed ? <Text testID="conversation-closed" style={s.banner}>{t('msg.closed')}</Text> : null}
          {safety?.other_member_left ? <Text style={s.banner}>{t('msg.otherLeft')}</Text> : null}
          {safety?.blocked_by_me ? <Text style={s.banner}>{t('msg.blocked')}</Text> : null}
          <ScrollView contentContainerStyle={s.messageList}>
            {loadingMessages ? <ActivityIndicator accessibilityLabel={t('msg.loadingMessages')} /> : messageIssue ? null : <>
              {hasOlderMessages ? <Button title={t('msg.older')} onPress={() => setMessagePages(value => value + 1)} /> : null}
              {!messages.length ? <Text style={s.muted}>{t('msg.none')}</Text> : messages.map(message => { const own = message.sender_id === userId; return <View key={message.id} style={[s.bubble, own ? s.bubbleOwn : s.bubbleOther]}><Text style={own ? s.bubbleOwnText : s.bubbleText}>{message.body}</Text><View style={s.bubbleMeta}><Text style={[s.messageTime, own && s.messageTimeOwn]}>{new Date(message.created_at).toLocaleTimeString(localeTag(language), { hour: '2-digit', minute: '2-digit' })}</Text>{!own ? <ReportButton kind="message" targetId={message.id} compact /> : null}</View></View>; })}
            </>}
          </ScrollView>
          {messageIssue ? <Text accessibilityRole="alert" style={s.error}>{t(messageIssue)}</Text> : null}
          {sendIssue ? <Text accessibilityRole="alert" style={s.error}>{t(sendIssue)}</Text> : null}
          <View style={s.composer}><TextInput accessibilityLabel={t('msg.input')} value={draft} onChangeText={setDraft} editable={!composerLocked} placeholder={t(composerLocked ? 'msg.closedPlaceholder' : 'msg.placeholder')} placeholderTextColor="#646B80" multiline maxLength={4000} style={s.input} /><Pressable accessibilityRole="button" accessibilityLabel={t('msg.send')} disabled={sending || !draft.trim() || composerLocked} onPress={() => void send()} style={[s.send, (sending || !draft.trim() || composerLocked) && s.disabled]}><Icon name="send" size={18} color="#FFFFFF" /></Pressable></View>
        </>}
      </View> : null}
    </View>
  </View>;
}

const s = StyleSheet.create({
  page: { flex: 1, width: '100%', padding: 16, gap: 14, backgroundColor: '#FAFAFD' }, pageMobile: { padding: 12, gap: 10 }, pageTitleMobile: { fontSize: 24 }, headerCopy: { flex: 1, minWidth: 0 }, backButton: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center', marginLeft: -8 }, buttonQuiet: { backgroundColor: 'transparent', paddingHorizontal: 6, minHeight: 44 }, buttonTextQuiet: { color: '#5B34E6', fontSize: 14 }, pressed: { opacity: 0.72 }, center: { flex: 1, alignItems: 'center', justifyContent: 'center' }, header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }, pageTitle: { color: '#11162F', fontSize: 29, fontWeight: '900' }, muted: { color: '#555C72', fontSize: 13, lineHeight: 19 }, shell: { flex: 1, minHeight: 540, flexDirection: 'row', backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: '#E9EAF1', borderRadius: 20, overflow: 'hidden' }, shellMobile: { flexDirection: 'column', minHeight: 0, flex: 1 }, threadPane: { width: 330, borderRightWidth: 1, borderRightColor: '#E9EAF1', padding: 12 }, threadPaneMobile: { width: '100%', flex: 1, borderRightWidth: 0 }, threadList: { gap: 6 }, thread: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 10, minHeight: 56, borderRadius: 13 }, threadActive: { backgroundColor: '#EEE9FF' }, threadIcon: { width: 38, height: 38, borderRadius: 12, backgroundColor: '#F4F1FF', alignItems: 'center', justifyContent: 'center' }, threadCopy: { flex: 1 }, threadTitle: { color: '#11162F', fontSize: 15, fontWeight: '800' }, threadDate: { color: '#555C72', fontSize: 12, marginTop: 2 }, conversationPane: { flex: 1, backgroundColor: '#FCFCFE' }, conversationPaneMobile: { minHeight: 0, flex: 1 }, conversationHeader: { minHeight: 64, padding: 14, backgroundColor: '#FFFFFF', borderBottomWidth: 1, borderBottomColor: '#E9EAF1', flexDirection: 'row', alignItems: 'center', gap: 10 }, conversationTitle: { color: '#11162F', fontSize: 15, fontWeight: '900' }, messageList: { flexGrow: 1, padding: 16, gap: 10, justifyContent: 'flex-end' }, bubble: { maxWidth: '82%', paddingHorizontal: 12, paddingVertical: 10, borderRadius: 15, gap: 4 }, bubbleOwn: { alignSelf: 'flex-end', backgroundColor: '#7048FF' }, bubbleOther: { alignSelf: 'flex-start', backgroundColor: '#EFF0F4' }, bubbleText: { color: '#11162F', fontSize: 15, lineHeight: 21 }, bubbleOwnText: { color: '#FFFFFF', fontSize: 15, lineHeight: 21 }, messageTime: { color: '#555C72', fontSize: 11 }, messageTimeOwn: { color: '#EFEBFF' }, composer: { flexDirection: 'row', alignItems: 'flex-end', gap: 8, padding: 12, backgroundColor: '#FFFFFF', borderTopWidth: 1, borderTopColor: '#E9EAF1' }, input: { flex: 1, minHeight: 44, maxHeight: 120, borderWidth: 1, borderColor: '#D5D7E2', borderRadius: 12, paddingHorizontal: 12, paddingVertical: 10, fontSize: 15, color: '#11162F', backgroundColor: '#FFFFFF' }, send: { width: 44, height: 44, borderRadius: 22, backgroundColor: '#7048FF', alignItems: 'center', justifyContent: 'center' }, button: { backgroundColor: '#7048FF', minHeight: 44, paddingHorizontal: 14, borderRadius: 12, alignItems: 'center', justifyContent: 'center' }, buttonText: { color: '#FFFFFF', fontWeight: '800', fontSize: 14 }, disabled: { opacity: 0.45 }, error: { color: '#B42318', padding: 10, fontSize: 12 }, empty: { flex: 1, minHeight: 260, alignItems: 'center', justifyContent: 'center', gap: 10, padding: 24 }, emptyCompact: { alignItems: 'center', justifyContent: 'center', gap: 8, paddingVertical: 24 }, emptyImage: { width: 154, height: 103, borderRadius: 13 }, emptyTitle: { color: '#11162F', fontSize: 17, fontWeight: '900' }, stack: { gap: 10 }, headerActions: { marginLeft: 'auto', flexDirection: 'row', gap: 6 }, safetyButton: { minHeight: 44, paddingHorizontal: 12, borderRadius: 10, borderWidth: 1, borderColor: '#E9EAF1', justifyContent: 'center' }, safetyText: { color: '#8A1C3A', fontWeight: '800', fontSize: 12 }, banner: { backgroundColor: '#FFF4D6', color: '#5A3E00', fontSize: 12, padding: 10 }, bubbleMeta: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 6 },
});