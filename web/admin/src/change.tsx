import {
  type Attempt,
  accountKey,
  failed,
  opened,
  readForm,
  refused,
  type Sendable,
  useErrors,
  useSession,
} from "@axiom/app";
import { Dialog, TextField } from "@axiom/boards/ds";
import { ActionButton, type DiffRow, DiffRows, FormError, ReasonPicks, Stack, Tag, Text } from "@axiom/ui";
import { useIsFetching, useMutation, useQueryClient } from "@tanstack/react-query";
import { type ReactNode, useEffect, useId, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { keepsNoUndo, type Risk, riskOf } from "./change-risk";
import { say } from "./toasts";
import { unsettled } from "./unsettled";

// A change is one write of the admin API, which the person does for a reason that goes to the audit log (never required
// of the person unless the platform asks for one, session.reason_required: with the box empty the dialog sends a sentence
// it wrote itself, the owner's decision in #731 comment 7419087645), and which the
// server does at most once per Idempotency-Key (api/admin.yaml). ChangeDialog is the one way a page makes it: the
// fields of the change, the reason, a button that says what it does (and, for a risky change, a name to type first),
// and afterwards what happened, including when the answer is the stored result of an earlier try. When it cannot be
// known whether a try was done, the form locks and only that request is sent again, also after the dialog was closed
// and opened again or the person signed in again (unsettled.ts); when the thing changed since it was read, nothing is
// sent until the form is filled again from what is current. The design's one write flow (adChange in admin_core.js)
// adds what the change does before and after, a line on its risk, the sentence the log will keep, common reasons to pick,
// and for a change whose result needs no reading a toast in place of the result, with an undo when the change has an
// inverse and is not one of the eight that nothing takes back (change-risk.ts).

// What a form says when it cannot make the request from what was typed.
export type Problem = { problem: string };
export const isProblem = (value: unknown): value is Problem =>
  typeof value === "object" && value !== null && "problem" in value;

type Sent<T> = { data: T; replayed: boolean };
export type Context = { reason: string; key: string };
// What a change answered, with the reason it was made for: a request sent again after the dialog was opened anew has no
// form to read the reason from, and its undo needs it.
type Made<T> = Sent<T> & { reason: string };

// The common reasons under the reason box (adReasons), as keys of change.picks.
const picks = ["routine", "request", "incident", "price", "risk"] as const;

type Props<Input, Out> = {
  title: string;
  // What is being changed, the same each time its dialog opens, so an unsettled try is met again: the kind of change and
  // the thing it is made to ("credit-grant:" + the account's id).
  operation: string;
  intro?: ReactNode;
  // What the change does to each field it changes, before it is made.
  diff?: readonly DiffRow[];
  // One line on what could go wrong, for a change with a risk the person should weigh.
  warn?: ReactNode;
  // The kind of risk the change runs, which the dialog says in a line of its own; absent takes the kind of change's
  // (change-risk.ts), and a dangerous or name-confirmed one is a removal.
  risk?: Risk;
  // The sentence the audit log keeps when the person writes no reason, where the title and the diff would be vague.
  // It may say no more than the dialog shows: it goes to the log.
  autoReason?: string;
  action: string;
  danger?: boolean;
  // Whether the change can be sent yet; false keeps the action disabled, as while the fields' choices load.
  ready?: boolean;
  // A word the person must type before the change is sent, always (STOP, a model ID to publish).
  confirm?: string;
  // The name of what the change removes, typed first only when the platform asks for that (confirm_by_name).
  confirmName?: string;
  // The fields of the change, besides the reason; error is the failure of the last try, to mark a field.
  fields?: (error: unknown) => ReactNode;
  // The request's content from what was typed, or the problem with it.
  read: (values: Record<string, string>) => Input | Problem;
  send: (input: Input, context: Context) => Promise<Sent<Out>>;
  done: (out: Out) => ReactNode;
  // A change whose result says for itself how it went (a test that ran and failed), shown without the generic "Done".
  verdict?: boolean;
  // What the person reads while a slow change is on its way, beside the locked form.
  waiting?: ReactNode;
  // What a refusal means for this change, where the error code's words for every page would not say; undefined keeps
  // those.
  explain?: (error: unknown) => string | undefined;
  onClose: () => void;
  // For a change made as of a revision: fills the dialog again from what the page has now (useSnapshot), once the
  // server has said the revision it read is stale.
  reload?: () => void;
  // Says the result in a toast and closes the dialog, in place of showing done: for a change whose result needs no
  // reading. A result shown once, such as a secret, keeps to done.
  toast?: (out: Out, replayed: boolean) => string;
  // A replayed answer gets the line that nothing was done twice, in place of the toast. A change whose toast also moves
  // the page on from what it did (the bulk changes: the picked ones done leave the pick, the refused say why) sets this
  // and gets its toast with replayed told, so the replay is no less told than a first answer.
  tellsReplay?: boolean;
  // The change's inverse, offered in the toast for five seconds. It is sent at once, with a key of its own and the
  // change's reason marked as the undo's, and no dialog: an answer that does not say it was done says it may have been.
  // Not offered for the kinds of change that have none (keepsNoUndo).
  undo?: (out: Out, context: Context) => Promise<unknown>;
};

type State = Attempt<unknown>["state"];

// A request as it first went out: its key and body are fixed in it, so sending it again after a lost answer sends exactly
// that, whatever the page has refreshed since.
type Call<Out> = () => Promise<Made<Out>>;

const newKey = () => crypto.randomUUID();

// One key per intended change, made when the dialog opens: pressing the button again, or sending after a lost
// response, is the same change and not a second one (attempt.ts). A try that is unsettled is held outside the dialog
// and found again when it opens, as the request that must be settled before anything else is sent. A change that was
// done refreshes everything the admin shows.
function useChange<Out>(operation: string, finish: (made: Made<Out>) => void) {
  const queryClient = useQueryClient();
  const { user, account } = useSession();
  const scope = `${user.id}/${account}/${operation}`;
  const refresh = () => queryClient.invalidateQueries({ queryKey: [accountKey] });
  const [carried] = useState(() => unsettled.get(scope));
  const [attempt, setAttempt] = useState<Attempt<Call<Out>>>(() =>
    carried ? { state: "unknown", key: carried.key, request: carried.request as Call<Out> } : opened(newKey()),
  );
  // Whether the form this try was typed in is gone: the dialog was opened again, and what is left is the request.
  const [lost, setLost] = useState(carried !== undefined);
  const mutation = useMutation({
    // The variables hold what the person typed, a supplier's login among it. Nothing keeps them once the dialog is
    // gone: gcTime 0 drops the cache entry as soon as no dialog watches it.
    gcTime: 0,
    mutationFn: ({ call }: { from: Sendable<Call<Out>>; call: Call<Out> }) => call(),
    onError: (error, { from, call }) => {
      const next = failed(from, call, error, newKey);
      setAttempt(next);
      if (next.state === "unknown") {
        unsettled.hold(scope, { key: next.key, request: next.request });
      } else {
        unsettled.drop(scope, from.key);
      }
      // Someone changed the thing since it was read: fetch what it is now, for the form to be filled from.
      if (next.state === "stale") {
        void refresh();
      }
    },
    onSuccess: async (made, { from }) => {
      unsettled.drop(scope, from.key);
      await refresh();
      finish(made);
    },
  });
  const restart = () => {
    unsettled.drop(scope);
    mutation.reset();
    setLost(false);
    setAttempt(opened(newKey()));
  };
  return {
    attempt,
    mutation,
    refresh,
    lost,
    send: (from: Sendable<Call<Out>>, call: Call<Out>) => {
      unsettled.own(scope, from.key);
      mutation.mutate({ from, call });
    },
    restart,
  };
}

// The thing a dialog changes, as the person read it. The form is filled from this copy and the revision the change is
// made against is this copy's, so a refresh of the page underneath cannot pair a new revision with the old content and
// put that over someone else's change. reload takes what the page has now.
export function useSnapshot<T>(live: T) {
  const [read, setRead] = useState(live);
  return [read, () => setRead(live)] as const;
}

type FieldProblem = { message: string; field?: "reason" | "confirm" };
type Change<Out> = ReturnType<typeof useChange<Out>>;

// reasonRequired is whether the platform asks for a reason on every change. The server decides again on each request; the
// page only says so before the form is sent, and a node that does not send the field reads as optional.
const reasonRequired = (session: { reason_required?: boolean }) => session.reason_required === true;

function useDialogLabels() {
  const { t } = useTranslation();
  return {
    close: t("change.close"),
    reload: t("change.reload"),
    resend: t("change.resend"),
    giveUp: t("change.giveUp"),
    cancel: t("cancel", { ns: "common" }),
  };
}

// The longest reason the API takes (Reason in api/admin.yaml, checked by change.test.tsx). Every reason sent, typed,
// automatic or an undo's, is cut to it from the tail, counting characters as the schema does.
const reasonMax = 1000;
const clampReason = (reason: string) => [...reason].slice(0, reasonMax).join("");

// The reason when nobody writes one (adWhy in admin_set2.js): the page's own sentence, else the title with the names of
// what is changed ("Edit: Sign-in attempts; Lockout"). It never carries a value: a dialog's rows are shown text and
// cannot tell a number from a URL with a token in it, and the log is kept for good. A page that knows its values are
// safe to tell (settings-drafts.tsx: numbers, enums, booleans) passes its own sentence.
function useAutoReason({ title, diff, autoReason }: Pick<Props<unknown, unknown>, "title" | "diff" | "autoReason">) {
  const { t } = useTranslation();
  if (autoReason !== undefined) return clampReason(autoReason);
  if (!diff?.length) return clampReason(title);
  const names = diff.slice(0, 3).map(({ label }) => label);
  const more = diff.length > 3 ? t("change.autoMore", { count: diff.length }) : "";
  return clampReason(t("change.autoWith", { title, changes: names.join(t("change.autoJoin")) + more }));
}

export function ChangeDialog<Input, Out>(given: Props<Input, Out>) {
  // A removal's name is asked for only when the platform turns it on (session.confirm_by_name); the change is still a
  // removal without it, so its risk is taken with the name.
  const named = useSession().confirm_by_name === true ? given.confirmName : undefined;
  const confirm = given.confirm ?? named;
  const props = {
    ...given,
    risk: riskOf(given.operation, { ...given, confirm: given.confirm ?? given.confirmName }),
    confirm,
  };
  const { done, onClose, title, reload, verdict, action, danger, ready = true } = props;
  const { t } = useTranslation();
  const change = useChange<Out>(props.operation, useToastResult(props));
  const { attempt, mutation, lost } = change;
  const form = useChangeForm(props, change);
  const fetching = useIsFetching({ queryKey: [accountKey] }) > 0;
  const close = () => {
    if (!mutation.isSuccess && (attempt.state === "unknown" || attempt.state === "reused")) void change.refresh();
    onClose();
  };
  const moves = {
    state: attempt.state,
    lost,
    success: mutation.isSuccess,
    fetching,
    pending: mutation.isPending,
    ready,
    formId: form.id,
    action,
    danger,
    reload: reload ? form.refill : undefined,
    restart: change.restart,
    close,
  };
  const labels = useDialogLabels();
  return (
    <Dialog
      title={title}
      closeLabel={t("dialog.close", { ns: "common" })}
      onClose={close}
      primary={next(moves, labels)}
      secondary={back(moves, labels)}
    >
      {mutation.isSuccess ? (
        <Result replayed={mutation.data.replayed} verdict={verdict}>
          {done(mutation.data.data)}
        </Result>
      ) : (
        <form
          key={form.version}
          id={form.id}
          noValidate
          onSubmit={(event) => {
            event.preventDefault();
            form.submit(event.currentTarget);
          }}
        >
          <Stack>
            <ChangeBody {...props} change={change} problem={form.problem} reason={form.reason} />
          </Stack>
        </form>
      )}
    </Dialog>
  );
}

// The reason that is sent: what the person wrote, else the sentence the dialog wrote.
const reasonOf = (typed: string, auto: string) => clampReason(typed || auto);

function useChangeForm<Input, Out>(props: Props<Input, Out>, change: Change<Out>) {
  const { read, send, confirm, reload } = props;
  const { t } = useTranslation();
  const required = reasonRequired(useSession());
  const auto = useAutoReason(props);
  const { attempt, mutation } = change;
  const id = useId();
  // Refill remounts the form so its fields take their new initial values.
  const [version, setVersion] = useState(0);
  const [problem, setProblem] = useState<FieldProblem>();
  // The reason is held here rather than read from the form: a picked reason is put in the box from outside it, and the
  // reason outlives a refill, which remounts the fields.
  const [reason, setReason] = useState("");
  // Whether the person opened the box under the sentence the dialog wrote (rewrite), with that sentence in it.
  const [rewriting, setRewriting] = useState(false);
  const refill = () => {
    reload?.();
    change.restart();
    setProblem(undefined);
    setVersion((made) => made + 1);
  };
  const submit = (element: HTMLFormElement) => {
    if (mutation.isPending) return;
    if (attempt.state === "unknown") {
      change.send(attempt, attempt.request);
      return;
    }
    if (attempt.state !== "editing") return;
    const values = readForm(element);
    const typed = reason.trim();
    const input = read(values);
    if (isProblem(input)) {
      setProblem({ message: input.problem });
    } else if (required && !typed) {
      setProblem({ message: t("change.reasonMissing"), field: "reason" });
    } else if (confirm !== undefined && values.confirm !== confirm) {
      setProblem({ message: t("change.confirmMismatch"), field: "confirm" });
    } else {
      setProblem(undefined);
      const { key } = attempt;
      // An empty box is never refused here unless the platform asks for a reason; the log then still has one.
      const said = reasonOf(typed, auto);
      change.send(attempt, () => send(input, { reason: said, key }).then((sent) => ({ ...sent, reason: said })));
    }
  };
  const rewrite = () => {
    setReason(auto);
    setRewriting(true);
  };
  const { risk } = props;
  return {
    id,
    version,
    problem,
    refill,
    submit,
    reason: { value: reason, onChange: setReason, rewriting, rewrite, required, auto, risk },
  };
}

type Moves = {
  state: State;
  lost: boolean;
  success: boolean;
  fetching: boolean;
  pending: boolean;
  ready: boolean;
  formId: string;
  action: string;
  danger?: boolean;
  reload?: () => void;
  restart: () => void;
  close: () => void;
};

function next(moves: Moves, labels: { reload: string; close: string; resend: string }) {
  const { state, lost, success, fetching, pending, ready, formId, action, danger, reload, close } = moves;
  if (!lost && state === "stale" && reload) {
    return { label: labels.reload, onClick: reload, disabled: fetching, busy: fetching };
  }
  if (success || state === "stale" || state === "reused") {
    return { label: labels.close, onClick: close };
  }
  return {
    label: state === "unknown" ? labels.resend : action,
    form: formId,
    disabled: pending || !ready,
    busy: pending,
    danger: !lost && danger,
  };
}

function back({ state, lost, success, pending, restart, close }: Moves, labels: { giveUp: string; cancel: string }) {
  if (success || state === "reused") return undefined;
  if (lost) {
    return state === "unknown" ? { label: labels.giveUp, onClick: restart, disabled: pending } : undefined;
  }
  return { label: labels.cancel, onClick: close };
}

// The reason as the form holds it: what is typed, and what shapes its box: whether one is required, the sentence the
// dialog writes in its place, and the risk the change runs.
type Reason = {
  value: string;
  onChange: (value: string) => void;
  rewriting: boolean;
  rewrite: () => void;
  required: boolean;
  auto: string;
  risk?: Risk;
};

function ChangeBody<Input, Out>({
  intro,
  diff,
  warn,
  fields,
  confirm,
  explain,
  waiting,
  change,
  problem,
  reason,
}: Props<Input, Out> & { change: Change<Out>; problem?: FieldProblem; reason: Reason }) {
  const { t } = useTranslation();
  const errors = useErrors();
  const { attempt, mutation, lost } = change;
  const editing = attempt.state === "editing";
  const notice = useRef<HTMLDivElement>(null);
  useEffect(() => {
    // The dialog scrolls only its body. Bring a locked form's notice back beside the actions.
    if (!editing) notice.current?.scrollIntoView({ block: "nearest" });
  }, [editing]);
  const said = (
    <Said problem={problem?.message ?? null} state={attempt.state} error={mutation.error} explain={explain} />
  );
  if (lost) {
    return attempt.state === "unknown" ? (
      <FormError>
        {mutation.error ? <p>{errors.message(mutation.error)}</p> : null}
        <Text tone="muted">{t("change.unsettled")}</Text>
      </FormError>
    ) : (
      said
    );
  }
  return (
    <>
      {intro ? (
        <Text as="div" tone="muted">
          <Stack gap={8}>{intro}</Stack>
        </Text>
      ) : null}
      {diff?.length ? <DiffRows rows={diff} /> : null}
      {warn ? <Text tone="warn">{warn}</Text> : null}
      {editing ? said : null}
      {/* A lost answer can only resend the request already fixed from these fields. */}
      <fieldset disabled={!editing || mutation.isPending}>
        <Stack>
          <ChangeFields fields={fields} confirm={confirm} error={mutation.error} problem={problem} reason={reason} />
        </Stack>
      </fieldset>
      {editing ? null : <div ref={notice}>{said}</div>}
      {mutation.isPending ? waiting : null}
    </>
  );
}

function ChangeFields({
  fields,
  confirm,
  error,
  problem,
  reason,
}: Pick<Props<unknown, unknown>, "fields" | "confirm"> & { error: unknown; problem?: FieldProblem; reason: Reason }) {
  const { t } = useTranslation();
  const errors = useErrors();
  const { required, auto, risk } = reason;
  return (
    <>
      {fields?.(error)}
      {risk ? <Text tone="warn">{t(`change.risk.${risk}`)}</Text> : null}
      {/* A change of no risk, with no reason asked for, shows the line the log will keep (adWhy); the rest show the box,
          and with it, when none is asked for, what an empty one comes to. */}
      {required || risk || reason.rewriting ? (
        <ReasonPicks
          label={t(required ? "change.reasonRequired" : "change.reasonOptional")}
          hint={required || reason.rewriting ? t("change.reasonHint") : t("change.autoIfEmpty", { reason: auto })}
          placeholder={t("change.reasonPlaceholder")}
          picksLabel={t("change.picksLabel")}
          picks={picks.map((pick) => t(`change.picks.${pick}`))}
          value={reason.value}
          onChange={reason.onChange}
          maxLength={reasonMax}
          error={problem?.field === "reason" ? problem.message : errors.field(error, "reason")}
        />
      ) : (
        <Stack gap={4}>
          <Text tone="muted">{t("change.autoLabel")}</Text>
          <Text>{auto}</Text>
          <div>
            <ActionButton variant="gho" size="sm" onClick={reason.rewrite}>
              {t("change.rewrite")}
            </ActionButton>
          </div>
        </Stack>
      )}
      {confirm === undefined ? null : (
        <TextField
          label={t("change.confirmLabel", { name: confirm })}
          name="confirm"
          autoComplete="off"
          error={problem?.field === "confirm" ? problem.message : errors.field(error, "confirm")}
        />
      )}
    </>
  );
}

// Said tells what stopped the change: a problem with what was typed, the server's refusal, or, when the dialog cannot
// simply send again, why not and what happens next.
function Said({
  problem,
  state,
  error,
  explain,
}: {
  problem: string | null;
  state: State;
  error: unknown;
  explain?: (error: unknown) => string | undefined;
}) {
  const { t } = useTranslation();
  const errors = useErrors();
  if (state === "stale" || state === "reused") {
    return <FormError>{t(`change.${state}`)}</FormError>;
  }
  const said = problem ?? (error ? (explain?.(error) ?? errors.message(error)) : null);
  if (state === "unknown") {
    return (
      <FormError>
        {said ? <p>{said}</p> : null}
        <Text tone="muted">{t("change.unknown")}</Text>
      </FormError>
    );
  }
  return said ? <FormError>{said}</FormError> : null;
}

// Result says what the change did. An answer that is the stored result of an earlier try is said to be one: nothing was
// done a second time.
function Result({ replayed, verdict, children }: { replayed: boolean; verdict?: boolean; children: ReactNode }) {
  const { t } = useTranslation();
  return (
    <Stack>
      {verdict ? null : (
        <div role="status">
          <Tag tone="ok" icon="check">
            {t("change.done")}
          </Tag>
        </div>
      )}
      {replayed ? (
        <div role="status">
          <Text tone="muted" icon="refresh">
            {t("change.replayed")}
          </Text>
        </div>
      ) : null}
      <Text as="div" tone="muted">
        <Stack gap={8}>{children}</Stack>
      </Text>
    </Stack>
  );
}

// useToastResult is what a change with a toast does once it is done: says so, with the undo when there is one, and closes
// the dialog. The undo goes out at once with a key of its own; it is not resent, so an answer that does not prove it
// was refused says it may have been done, and the person checks the page rather than undoing again.
function useToastResult<Input, Out>({ toast, tellsReplay, undo: inverse, operation, onClose }: Props<Input, Out>) {
  const undo = keepsNoUndo(operation) ? undefined : inverse;
  const { t } = useTranslation();
  const errors = useErrors();
  const queryClient = useQueryClient();
  const reverse = (made: Made<Out>, inverse: NonNullable<typeof undo>) => {
    const context = { reason: clampReason(t("change.undoReason", { reason: made.reason })), key: newKey() };
    inverse(made.data, context)
      .then(
        () => say(t("change.undone")),
        (error: unknown) =>
          say(refused(error) ? t("change.undoRefused", { message: errors.message(error) }) : t("change.undoUnknown"), {
            kind: "bad",
          }),
      )
      // Whatever the undo's answer, the page then shows what the server holds.
      .finally(() => queryClient.invalidateQueries({ queryKey: [accountKey] }));
  };
  return (made: Made<Out>) => {
    if (!toast) return;
    const message = made.replayed && !tellsReplay ? t("change.replayedToast") : toast(made.data, made.replayed);
    say(message, {
      kind: "ok",
      action: undo ? { label: t("change.undo"), onClick: () => reverse(made, undo) } : undefined,
    });
    onClose();
  };
}
