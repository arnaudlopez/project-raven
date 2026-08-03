import { useEffect, useState } from 'react'

export function TranscriptTab() {
  const [state, setState] = useState<Awaited<ReturnType<typeof window.raven.meetingGetAudioState>> | null>(null)

  useEffect(() => {
    window.raven.meetingGetAudioState().then(setState).catch(() => {})
    return window.raven.onMeetingAudioStateChanged(setState)
  }, [])

  return (
    <div className="flex flex-1 flex-col justify-center px-6 py-8">
      <div className="space-y-3">
        <div className="flex items-center justify-between rounded-xl border border-white/10 bg-white/5 px-4 py-3">
          <div>
            <p className="text-sm font-medium text-white/85">Enregistrement local</p>
            <p className="mt-0.5 text-xs text-white/40">Pistes micro et système séparées</p>
          </div>
          <div className="flex items-center gap-2">
            <span className={`h-2 w-2 rounded-full ${state?.recordingEnabled ? 'animate-pulse bg-red-400' : 'bg-white/20'}`} />
            <span className="text-xs font-medium text-white/60">{state?.recordingEnabled ? 'Actif' : 'Inactif'}</span>
          </div>
        </div>

        <div className="flex items-center justify-between rounded-xl border border-white/10 bg-white/5 px-4 py-3">
          <div>
            <p className="text-sm font-medium text-white/85">Mode Shadow</p>
            <p className="mt-0.5 text-xs text-white/40">GPT Realtime · texte uniquement</p>
          </div>
          <div className="flex items-center gap-2">
            <span className={`h-2 w-2 rounded-full ${
              state?.shadowConnection === 'connected'
                ? 'bg-emerald-400'
                : state?.shadowEnabled
                  ? 'animate-pulse bg-amber-400'
                  : 'bg-white/20'
            }`} />
            <span className="text-xs font-medium capitalize text-white/60">
              {state?.shadowEnabled ? state.shadowConnection : 'Inactif'}
            </span>
          </div>
        </div>
      </div>

      <div className="mt-5 text-center">
        <h3 className="text-sm font-medium text-white/60">Transcription après la réunion</h3>
        <p className="mx-auto mt-1 max-w-[300px] text-xs leading-relaxed text-white/35">
          Le MVP ne diffuse pas de transcription en direct. Lorsque Enregistrer est actif, la transcription sera produite depuis l’audio local dans le parcours post-réunion.
        </p>
      </div>
    </div>
  )
}
