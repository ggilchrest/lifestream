import type { InferenceProvider } from '@lifestream/runtime/inference';
import {
  SHARED_PROVIDER_PREEMPTION_BOUND_MS, SHARED_PROVIDER_SLOT_RELEASE_BOUND_MS,
} from '@lifestream/runtime/understanding/coordinator';

export type EmailInferenceSelection = Readonly<{
  instance: InferenceProvider;
  nativeInstanceRef: string;
  providerId: string;
  providerRevision: string;
  model: string;
  modelRevision: string;
  configurationDigest: string;
}>;

export type EmailInferenceQualification = Readonly<{
  selection: EmailInferenceSelection;
  evidenceRef: string;
  expiresAt: number;
  preemptionBoundMs: number;
  slotReleaseBoundMs: number;
  revocation: AbortSignal;
  current(): boolean;
}>;

export function qualifiedEmailInference(input: {
  selection: EmailInferenceSelection;
  proof: EmailInferenceQualification | null | undefined;
  selectionCurrent(): boolean;
  now?: () => number;
}) {
  const { proof, selection } = input;
  if (!proof) return;
  const selected = proof.selection;
  const { evidenceRef, expiresAt, preemptionBoundMs, slotReleaseBoundMs, revocation, current: evidenceCurrent } = proof;
  const sameSelection = () => proof.selection === selected && selected.instance === selection.instance &&
    selected.nativeInstanceRef === selection.nativeInstanceRef &&
    selected.providerId === selection.providerId && selected.providerRevision === selection.providerRevision &&
    selected.model === selection.model && selected.modelRevision === selection.modelRevision &&
    selected.configurationDigest === selection.configurationDigest;
  const now = input.now ?? Date.now;
  const remaining = expiresAt - now();
  if (typeof evidenceRef !== 'string' || !evidenceRef.trim() || evidenceRef.length > 256 || !Number.isSafeInteger(expiresAt) ||
    remaining <= 0 || remaining > 86_400_000 ||
    !(revocation instanceof AbortSignal) || typeof evidenceCurrent !== 'function' ||
    !Number.isFinite(preemptionBoundMs) || preemptionBoundMs < 0 || preemptionBoundMs > SHARED_PROVIDER_PREEMPTION_BOUND_MS ||
    !Number.isFinite(slotReleaseBoundMs) || slotReleaseBoundMs < 0 || slotReleaseBoundMs > SHARED_PROVIDER_SLOT_RELEASE_BOUND_MS) return;
  const signal = AbortSignal.any([revocation, AbortSignal.timeout(Math.ceil(remaining))]);
  const current = () => {
    try {
      return !signal.aborted && now() < expiresAt && sameSelection() && proof.evidenceRef === evidenceRef &&
        proof.expiresAt === expiresAt && proof.preemptionBoundMs === preemptionBoundMs &&
        proof.slotReleaseBoundMs === slotReleaseBoundMs && proof.revocation === revocation &&
        proof.current === evidenceCurrent && evidenceCurrent() === true && input.selectionCurrent();
    } catch {
      return false;
    }
  };
  return current() ? { preemptionBoundMs, slotReleaseBoundMs, current, signal } : undefined;
}
