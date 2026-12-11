import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  createPatient,
  findByPhone,
  listLifeInsurances,
  listPatients,
  listSites,
  listSpecializations,
  updatePatient,
} from '../../shared/api/mock-patients';
import type { ListParams, Patient, PatientInput } from '../../shared/api/types';

export const patientKeys = {
  all: ['patients'] as const,
  list: (p: ListParams) => ['patients', 'list', p] as const,
  phone: (phone: string) => ['patients', 'phone', phone] as const,
};

export function usePatientList(params: ListParams) {
  return useQuery({
    queryKey: patientKeys.list(params),
    queryFn: () => listPatients(params),
    placeholderData: keepPreviousData,
  });
}

export function useSites() {
  return useQuery({ queryKey: ['sites'], queryFn: listSites, staleTime: Infinity });
}

export function useSpecializations() {
  return useQuery({ queryKey: ['specializations'], queryFn: listSpecializations, staleTime: Infinity });
}

export function useLifeInsurances() {
  return useQuery({ queryKey: ['life-insurances'], queryFn: listLifeInsurances, staleTime: Infinity });
}

/** Hồ sơ cùng SĐT; chỉ chạy khi có SĐT. */
export function useSamePhone(phone: string) {
  return useQuery({
    queryKey: patientKeys.phone(phone),
    queryFn: () => findByPhone(phone),
    enabled: phone.trim().length >= 9,
  });
}

export function useCreatePatient() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: PatientInput) => createPatient(input),
    onSuccess: () => qc.invalidateQueries({ queryKey: patientKeys.all }),
  });
}

export function useUpdatePatient() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ code, patch }: { code: string; patch: Partial<Omit<Patient, 'code'>> }) =>
      updatePatient(code, patch),
    onSuccess: () => qc.invalidateQueries({ queryKey: patientKeys.all }),
  });
}
