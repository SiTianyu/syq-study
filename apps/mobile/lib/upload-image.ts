import type { PickedImage } from '../components/ImagePicker';

/** Append compressed image to multipart form with explicit MIME (fixes HEIC→JPEG uploads on web). */
export function appendImageToFormData(
  form: FormData,
  img: PickedImage,
  fieldName = 'image',
): void {
  const { data, mimeType, name } = img;
  if (typeof data === 'string') {
    form.append(fieldName, {
      uri: data,
      type: mimeType,
      name,
    } as unknown as Blob);
  } else {
    form.append(fieldName, new File([data], name, { type: mimeType }), name);
  }
}
