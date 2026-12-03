import { useQuery } from '@tanstack/react-query'
import { signedUrl } from '@/api/media'

/** Resolves a private-bucket path to a short-lived signed URL (cached ~50 min). */
export function useSignedUrl(bucket: 'couple-media' | 'avatars', path: string | null | undefined) {
  return useQuery({
    queryKey: ['signed-url', bucket, path],
    queryFn: () => signedUrl(bucket, path as string, 3600),
    enabled: Boolean(path),
    staleTime: 50 * 60 * 1000,
    gcTime: 60 * 60 * 1000,
  })
}

export function useAvatarUrl(path: string | null | undefined): string | null {
  return useSignedUrl('avatars', path).data ?? null
}
