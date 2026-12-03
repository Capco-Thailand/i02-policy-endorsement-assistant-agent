import {
  skipToken,
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
import type { ChangeType, Decision, RequestBody } from './api';
import {
  checkEligibility,
  confirmReplacement,
  createRequest,
  getPolicies,
  getHistory,
  getPolicy,
  getEvidence,
  getRules,
  getRequestContext,
  getSession,
  signIn,
  signOut,
  prepareProposal,
  getProposal,
  decideProposal,
  WorkflowConflict,
} from './api';

export const queryKeys = {
  session: ['session'],
  policies: ['policies'],
  history: ['history'],
  policy: (policyId: string) => ['policies', policyId],
  evidence: (policyId: string, query: string) => [
    'policies',
    policyId,
    'evidence',
    query,
  ],
  rules: (
    policyId: string,
    changeType: RequestBody['changeType'],
    requestedEffectiveDate: string,
  ) => ['policies', policyId, 'rules', changeType, requestedEffectiveDate],
  requestContexts: (policyId: string) => [
    'policies',
    policyId,
    'request-context',
  ],
  proposal: (policyId: string, proposalId: string) => [
    'policies',
    policyId,
    'proposals',
    proposalId,
  ],
} as const;
export const useSession = () =>
  useQuery({ queryKey: queryKeys.session, queryFn: getSession, retry: false });
export const usePolicies = () =>
  useQuery({
    queryKey: queryKeys.policies,
    queryFn: getPolicies,
    retry: false,
  });
export const useHistory = () =>
  useQuery({ queryKey: queryKeys.history, queryFn: getHistory, retry: false });
export const usePolicy = (policyId: string) =>
  useQuery({
    queryKey: queryKeys.policy(policyId),
    queryFn: () => getPolicy(policyId),
    retry: false,
  });
export const useEvidence = (policyId: string, query: string) =>
  useQuery({
    queryKey: queryKeys.evidence(policyId, query),
    queryFn: () => getEvidence(policyId, query),
    retry: false,
  });
export const useRules = (
  policyId: string,
  changeType: RequestBody['changeType'],
  requestedEffectiveDate: string,
) =>
  useQuery({
    queryKey: queryKeys.rules(policyId, changeType, requestedEffectiveDate),
    queryFn: () => getRules(policyId, changeType, requestedEffectiveDate),
    retry: false,
  });
export const useSignIn = () =>
  useMutation({
    mutationFn: ({
      accountId,
      password,
    }: {
      accountId: string;
      password: string;
    }) => signIn(accountId, password),
  });
export const useSignOut = () => useMutation({ mutationFn: signOut });

export const useRequestContext = (
  policyId: string,
  changeType: ChangeType | '',
  replacementFor?: string,
) =>
  useQuery({
    queryKey: [
      ...queryKeys.requestContexts(policyId),
      changeType,
      replacementFor,
    ],
    queryFn: changeType
      ? () => getRequestContext(policyId, changeType, replacementFor)
      : skipToken,
    retry: false,
  });

export const useCreateRequest = (policyId: string, replacementFor?: string) =>
  useMutation({
    mutationFn: (body: RequestBody) =>
      createRequest(policyId, body, replacementFor),
  });

export const useEligibilityCheck = (policyId: string, requestId: string) =>
  useMutation({ mutationFn: () => checkEligibility(policyId, requestId) });
export const usePrepareProposal = (policyId: string, requestId: string) =>
  useMutation({ mutationFn: () => prepareProposal(policyId, requestId) });
export const useProposal = (policyId: string, proposalId: string) =>
  useQuery({
    queryKey: queryKeys.proposal(policyId, proposalId),
    queryFn: () => getProposal(policyId, proposalId),
    retry: false,
  });
export const useDecideProposal = (policyId: string, proposalId: string) => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (decision: Decision) =>
      decideProposal(policyId, proposalId, decision),
    onSuccess: (proposal) => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.history });
      void queryClient.invalidateQueries({
        queryKey: queryKeys.requestContexts(policyId),
      });
      queryClient.setQueryData(
        queryKeys.proposal(policyId, proposalId),
        proposal,
      );
    },
    onError: (error) => {
      if (
        error instanceof WorkflowConflict &&
        error.message === 'DECISION_CONFLICT'
      ) {
        void queryClient.invalidateQueries({
          queryKey: queryKeys.proposal(policyId, proposalId),
        });
      }
    },
  });
};

export const useConfirmReplacement = (policyId: string, proposalId: string) => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => confirmReplacement(policyId, proposalId),
    onSuccess: (proposal) => {
      const replacementKey = queryKeys.proposal(policyId, proposal.id);
      queryClient.setQueryData(replacementKey, proposal);
      void queryClient.invalidateQueries({
        queryKey: replacementKey,
        exact: true,
      });
      if (proposal.replacesProposalId) {
        void queryClient.invalidateQueries({
          queryKey: queryKeys.proposal(policyId, proposal.replacesProposalId),
        });
      }
      void queryClient.invalidateQueries({
        queryKey: queryKeys.requestContexts(policyId),
      });
    },
  });
};
