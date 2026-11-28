import { useQueryClient } from '@tanstack/react-query'
import { useCallback, useEffect, useRef, useState } from 'react'
import { activities, type ActivityInput } from '../api/activities'
import { markShownInline } from '../api/outbox'
import { taskInput, tasks as tasksApi, type Task } from '../api/tasks'
import { newId } from '../lib/uuid'
import { useOutboxWrite } from './useOutboxWrite'

/**
 * What to say once the entry is saved: by the server (`saved`), or kept on the phone until there is a network
 * (`queued`); and after it is undone (`undone`).
 */
export interface LogWords {
  saved: string
  queued: string
  undone: string
}

/**
 * Saves a new log entry through the outbox, closing the ticked tasks after it (one ordered outbox, so the server
 * knows the entry first). `onDone` hears once, when the server has it or when it is queued on the phone (a queued
 * change counts as saved), with an undo: delete the entry and reopen those tasks (on their current version). Lives on the page, not in the
 * form, so the undo still works after the form is gone.
 */
export function useLogEntry(onDone: (r: { text: string; undone: string; undo: () => void }) => void) {
  const qc = useQueryClient()
  const save = activities.useSave()
  const saveTask = tasksApi.useSave()
  const del = activities.useDelete()
  const [pendingId, setPendingId] = useState<string | null>(null)
  const ownsResult = pendingId !== null && save.variables?.id === pendingId
  const state = useOutboxWrite(save, ownsResult)
  const pending = useRef<{ id: string; words: LogWords; undo: () => void } | null>(null)

  const queued = ownsResult && state.waiting
  useEffect(() => {
    const p = pending.current
    if (!queued || !p) return
    pending.current = null
    setPendingId(null)
    onDone({ text: p.words.queued, undone: p.words.undone, undo: p.undo })
  }, [queued, onDone])

  const { mutate: saveEntry } = save
  const { mutate: saveTaskMutate } = saveTask
  const { mutate: deleteEntry } = del
  const submit = (input: ActivityInput, toClose: Task[], words: LogWords) => {
    const id = newId()
    const undo = () => {
      // reopen the tasks, then remove the entry. Each from its version now (the close may have reached the server and
      // bumped it, or the task been edited since): only the status and the link to this entry go back as they were.
      const now = qc.getQueryData<Task[]>(tasksApi.listKey)
      for (const t of toClose) {
        const current = now ? now.find((x) => x.id === t.id) : t
        if (!current) continue // deleted meanwhile: nothing to reopen
        saveTaskMutate({
          id: t.id,
          input: taskInput(current, { status: t.status, resolved_by_activity_id: t.resolved_by_activity_id }),
        })
      }
      deleteEntry(id)
    }
    pending.current = { id, words, undo }
    setPendingId(id)
    saveEntry(
      { id, input },
      {
        onSuccess: () => {
          if (pending.current?.id !== id) return // already said when it was queued
          pending.current = null
          setPendingId(null)
          onDone({ text: words.saved, undone: words.undone, undo })
        },
        onError: () => {
          // refused while the form is open: the form says so; the task writes that depended on this entry fail
          // too, and needn't be reported again
          if (pending.current?.id === id) pending.current = null
          for (const m of qc.getMutationCache().findAll({ mutationKey: tasksApi.listKey })) {
            const v = (m.state.variables as { input?: { resolved_by_activity_id?: string | null } } | undefined)?.input
            if (v?.resolved_by_activity_id === id) markShownInline(m.mutationId)
          }
        },
      },
    )
    for (const t of toClose) {
      saveTaskMutate({ id: t.id, input: taskInput(t, { status: 'done', resolved_by_activity_id: id }) })
    }
  }

  /** Forget a refusal shown by a form that is gone (a new painting starts clean). */
  const clear = useCallback(() => {
    pending.current = null
    setPendingId(null)
  }, [])

  return { submit, clear, busy: state.busy, error: ownsResult ? save.error : null }
}
