/**
 * Shared coordination state types for cloud auth and workspace sub-slices.
 *
 * @author Yusuf F. Adiputera
 */

/**
 * Shared mutable counter coordinating native credential operation ordering across slices.
 */
export interface NativeCredentialOperationState {
  operation: number;
}
