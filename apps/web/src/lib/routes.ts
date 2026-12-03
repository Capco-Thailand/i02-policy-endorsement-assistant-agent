import type { ChangeType } from './api';

export const routes = {
  signIn: '/',
  policies: '/policies',
  history: '/history',
  policy: (policyId: string) => `/policies/${encodeURIComponent(policyId)}`,
  request: (policyId: string) =>
    `/policies/${encodeURIComponent(policyId)}/request`,
  replacement: (
    policyId: string,
    replacementFor: string,
    changeType: ChangeType,
  ) =>
    `/policies/${encodeURIComponent(policyId)}/request?${new URLSearchParams({ replacementFor, changeType })}`,
  proposal: (policyId: string, proposalId: string) =>
    `/policies/${encodeURIComponent(policyId)}/proposals/${encodeURIComponent(proposalId)}`,
} as const;
