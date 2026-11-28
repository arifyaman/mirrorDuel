// Removes list[index] in O(1) by moving the last element into its slot.
// The order of the list is not kept, so only use it where order does not matter.
// Safe inside a backward loop (i from length - 1 down to 0): the element moved
// into `index` came from a higher slot, which the loop has already visited.
export function swapRemove(list, index) {
  const last = list.pop();
  if (index < list.length) list[index] = last;
}
