import { useMutation, useQueryClient } from '@tanstack/react-query';
import { api } from '../api';

const catalogQueries = new Set(['home','libraries','media','folders','favorites','shorts','scan']);

export function useAddVideoFolder() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: api.addLibrary,
    onSuccess: () => client.invalidateQueries({ predicate: query => catalogQueries.has(String(query.queryKey[0])) })
  });
}
