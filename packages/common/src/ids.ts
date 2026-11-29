const ALGORITHM_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isAlgorithmId(value: string): boolean {
  return ALGORITHM_ID.test(value);
}
