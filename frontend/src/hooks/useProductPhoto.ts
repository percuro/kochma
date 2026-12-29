import type { ChangeEvent } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { apiFetch } from '../lib/api';
import { shrinkImage } from '../lib/recipes';
import { groupKey, useGroupId } from './useGroupData';

/** What a photo may be; on a phone the choice includes the camera. */
export const PHOTO_TYPES = 'image/jpeg,image/png,image/webp,image/avif,image/heic';

/** The photo of a product: set it from a file field, or take it away. */
export function useProductPhoto(productId: number) {
  const gid = useGroupId();
  const queryClient = useQueryClient();
  const photo = useMutation({
    mutationFn: async (file: File | null) => {
      const path = `/v1/groups/${gid}/products/${productId}/photo`;
      if (file === null) return apiFetch(path, { method: 'DELETE' });
      // Made smaller on the device, like the photo of a recipe
      const image = await shrinkImage(file);
      return apiFetch(path, { method: 'PUT', body: image, headers: { 'Content-Type': image.type || 'image/jpeg' } });
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: groupKey(gid) }),
  });
  const pick = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (file) photo.mutate(file);
  };
  return { ...photo, pick };
}
