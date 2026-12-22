import React, { useEffect, useRef, useState } from 'react';
import { Pressable, Text, TextInput, View, StyleSheet } from 'react-native';
import { supabase } from '../backend/supabase';
import { useAuth } from '../account/AuthProvider';
import { AudienceChoice, type Audience } from '../account/AudienceChoice';
import { useStudentVerification } from '../account/verification';
import type { CommunityCategory } from './CommunityCatalog';
import type { Json } from '../backend/database.types';
import { useLanguage } from '../i18n/LanguageProvider';
import type { MessageKey } from '../i18n/messages';

/** Thrown inside publish() so the catch shows a translated message. */
class KeyedError extends Error { constructor(readonly key: MessageKey) { super(key); } }

function Button({ label, onPress, disabled }: { label: string; onPress: () => void; disabled?: boolean }) {
  return <Pressable accessibilityRole="button" disabled={disabled} onPress={onPress}
    style={[styles.button, disabled && { opacity: 0.5 }]}><Text style={styles.label}>{label}</Text></Pressable>;
}

function Field({ label, value, change }: { label: string; value: string; change: (value: string) => void }) {
  return <View><Text>{label}</Text><TextInput accessibilityLabel={label} style={styles.field}
    value={value} onChangeText={change} /></View>;
}

export function ActivityComposer({ category, city, onSignIn, onPublished, employer }: {
  employer?: {request_id: string; company: string};
  category: CommunityCategory; city: string; onSignIn: () => void; onPublished: () => void;
}) {
  const { session } = useAuth();
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<Record<string,string>>({});
  const { t } = useLanguage();
  // A message key, translated at render.
  const [message, setMessage] = useState<MessageKey | ''>('');
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const [audience, setAudience] = useState<Audience>('members');
  const { verifiedStudent } = useStudentVerification(open ? session : null);
  const kind = category === 'Events' ? 'event' : category === 'Trips' ? 'trip' : 'job';
  const field = (name: string, label: string) => <Field label={label} value={draft[name] ?? ''}
    change={value => setDraft(old => ({ ...old, [name]: value }))} />;
  async function publish() {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setMessage('');
    try {
      let details: Json;
      if (kind === 'job') {
        details = { company_name: draft.company ?? '', compensation_text: draft.pay ?? '', workplace_mode: draft.mode || 'onsite' };
      } else {
        const date = (draft.start ?? '').trim().replace(' ', 'T');
        const start = new Date(date);
        // Date can silently move an impossible day or a local clock gap forward.
        // Reject normalization before sending a different start time to the server.
        const parts = date.split(/[-T:]/).map(Number);
        if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(date) || !Number.isFinite(start.getTime()) || start.getTime() <= Date.now()
          || [start.getFullYear(), start.getMonth() + 1, start.getDate(), start.getHours(), start.getMinutes()]
            .some((value, i) => value !== parts[i]))
          throw new KeyedError('activity.futureDate');
        details = { [kind === 'trip' ? 'destination' : 'venue_name']: draft.place ?? '', starts_at: start.toISOString(), capacity: Number(draft.capacity) };
      }
      const args = { p_kind: kind as 'job' | 'trip' | 'event', p_title: draft.title || '', p_city: draft.city || '', p_description: draft.description || '', p_details: details };
      // A student-only post is created and narrowed in one server transaction.
      const { error } = employer && kind === 'job'
        ? await supabase.rpc('submit_employer_job', {
          p_request: employer.request_id, p_audience: audience, p_title: args.p_title, p_city: args.p_city,
          p_description: args.p_description, p_pay: draft.pay ?? '', p_mode: draft.mode || 'onsite',
        })
        : audience === 'verified_students'
        ? await supabase.rpc('publish_student_activity_for_audience', { p_audience: audience, ...args })
        : await supabase.rpc('publish_student_activity', args);
      if (error) throw new KeyedError(error.code === '42501' ? employer ? 'activity.employerCheck' : 'activity.needsAccount' :
        error.code === '22023' ? 'activity.checkDetails' : 'activity.unconfirmed');
      setOpen(false); setDraft({}); setMessage('activity.submitted'); onPublished();
    } catch (err) { setMessage(err instanceof KeyedError ? err.key : 'activity.failed'); }
    finally { lock.current = false; setBusy(false); }
  }
  return <View style={styles.panel}>
    {open ? <>
      {field('title',t('activity.title'))}{field('city',t('activity.city'))}{field('description',t('activity.description'))}
      {kind === 'job' ? <>{employer ? <Text>{t('activity.employer', { company: employer.company })}</Text> : field('company',t('activity.company'))}{field('pay',t('activity.pay'))}
        <Text>{t('activity.workplace')}</Text>{(['onsite','hybrid','remote'] as const).map(mode => <Button key={mode}
          label={(mode === (draft.mode || 'onsite') ? '✓ ' : '') + t(`community.mode.${mode}` as MessageKey)} onPress={() => setDraft(old => ({ ...old, mode }))} />)}</> :
        <>{field('place',t(kind === 'trip' ? 'activity.destination' : 'activity.venue'))}{field('start',t('activity.start'))}
          {field('capacity',t(kind === 'trip' ? 'activity.capacityTrip' : 'activity.capacityEvent'))}</>}
      <AudienceChoice value={audience} onChange={setAudience} disabled={busy} verifiedStudent={verifiedStudent} />
      <Button label={t('activity.publish')} disabled={busy} onPress={() => void publish()} />
      <Button label={t('activity.cancel')} disabled={busy} onPress={() => { setOpen(false); setMessage(''); }} />
    </> : <Button label={employer ? t('activity.postAs', { company: employer.company }) : t(kind === 'event' ? 'activity.postEvent' : kind === 'trip' ? 'activity.postTrip' : 'activity.postJob')} onPress={() => {
      if (!session) { onSignIn(); return; }
      setDraft({city}); setAudience('members'); setMessage(''); setOpen(true);
    }} />}
    {message ? <Text accessibilityRole="alert">{t(message)}</Text> : null}
  </View>;
}

export function ActivityResponse({ id, owner, category, onSignIn, onClosed }: {
  id: string; owner: string; category: CommunityCategory; onSignIn: () => void; onClosed: () => void;
}) {
  const { session } = useAuth();
  const { t } = useLanguage();
  const [state, setState] = useState<{ joined: boolean; applied: boolean; withdrawn: boolean } | null>(null);
  const [message, setMessage] = useState<MessageKey | ''>('');
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');
  const [closing, setClosing] = useState(false);
  const [retry, setRetry] = useState(0);
  const lock = useRef(false);
  const own = session?.user.id === owner;
  useEffect(() => {
    if (!session || own) return;
    let active = true;
    setState(null); setMessage('');
    void Promise.resolve(supabase.rpc('student_activity_response',{p_id:id,p_action:'state'})).then(({data,error}) => {
      if (!active) return;
      if (error || !data || typeof data !== 'object' || Array.isArray(data)) setMessage('activity.loadFailed');
      else setState({joined:data.joined === true,applied:data.applied === true,withdrawn:data.withdrawn === true});
    }).catch(() => { if (active) setMessage('activity.loadFailed'); });
    return () => { active = false; };
  }, [id, session?.user.id, own, retry]);
  async function act(action: string) {
    if (lock.current) return;
    lock.current = true; setBusy(true); setMessage('');
    try {
      const { error } = action === 'close' ? await supabase.rpc('close_student_activity',{p_id:id}) :
        await supabase.rpc('student_activity_response',{p_id:id,p_action:action,p_note:note.trim()});
      if (error) throw error;
      if (action === 'close') onClosed(); else setRetry(v => v + 1);
    } catch { setMessage('activity.actionFailed'); }
    finally { setBusy(false); lock.current = false; }
  }
  if (!session) return <Button label={t('activity.signIn')} onPress={onSignIn} />;
  const action = category === 'Jobs' ? state?.applied ? 'withdraw' : 'apply' : state?.joined ? 'leave' : 'join';
  return <View style={styles.panel}>
    {own ? <><Button label={t(closing ? 'activity.confirmClose' : 'activity.close')} disabled={busy}
      onPress={() => closing ? void act('close') : setClosing(true)} />
      {closing ? <Button label={t('activity.cancel')} disabled={busy} onPress={() => setClosing(false)} /> : null}</> :
      state?.withdrawn ? <Text>{t('activity.withdrawn')}</Text> : state ? <>
        {action === 'apply' ? <Field label={t('activity.note')} value={note} change={setNote} /> : null}
        <Button disabled={busy} label={t(action === 'apply' ? 'activity.apply' : action === 'withdraw' ? 'activity.withdraw' :
          action === 'leave' ? 'activity.leave' : category === 'Trips' ? 'activity.joinTrip' : 'activity.rsvp')} onPress={() => void act(action)} />
      </> : null}
    {message ? <><Text accessibilityRole="alert">{t(message)}</Text>
      {!own ? <Button label={t('activity.refresh')} onPress={() => setRetry(v => v + 1)} /> : null}</> : null}
  </View>;
}
const styles = StyleSheet.create({
  panel:{gap:10}, field:{backgroundColor:'white',borderWidth:1,borderColor:'#AAAABA',borderRadius:8,padding:10,minHeight:48,fontSize:15},
  button:{alignSelf:'flex-start',backgroundColor:'#4930BB',borderRadius:10,paddingHorizontal:14,minHeight:44,justifyContent:'center'},label:{color:'white',fontWeight:'700'},
});
