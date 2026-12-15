/** Count Unicode code points consistently with the API. */
export function validPasswordLength(value: string): boolean {
  const length = Array.from(value).length;
  return length >= 8 && length <= 64;
}

export function passwordLengthMessage(value: string, fa: boolean): string {
  if (!value || validPasswordLength(value)) return "";
  return fa ? "۸ تا ۶۴ کاراکتر" : "8–64 characters";
}
