import {
  applyPlannerVisibleOrder,
  getVisiblePlannerIdsAfterMove,
} from './planner-visible-order.util';

describe('planner visible order helpers', () => {
  it('moves a visible task to the requested row', () => {
    expect(getVisiblePlannerIdsAfterMove(['A', 'B', 'C', 'D'], 'A', 2)).toEqual([
      'B',
      'C',
      'A',
      'D',
    ]);
  });

  it('inserts a cross-day task at the target row', () => {
    expect(getVisiblePlannerIdsAfterMove(['A', 'B', 'C'], 'X', 1)).toEqual([
      'A',
      'X',
      'B',
      'C',
    ]);
  });

  it('keeps hidden/raw-only ids while moving the dragged task', () => {
    expect(
      applyPlannerVisibleOrder(['A', 'hidden', 'B', 'C'], ['D', 'A', 'B', 'C'], 'D'),
    ).toEqual(['D', 'A', 'hidden', 'B', 'C']);
  });

  it('maps a visible base restoration back to the base raw order', () => {
    // Raw base is A,B,C; hint projects B? Here the projected order is the
    // old hint order, and the user drags back to the base order.
    expect(applyPlannerVisibleOrder(['A', 'C', 'B'], ['A', 'B', 'C'], 'B')).toEqual([
      'A',
      'B',
      'C',
    ]);
  });

  it('leaves the projected order untouched when the dragged id is not visible', () => {
    expect(applyPlannerVisibleOrder(['A', 'B'], ['A', 'B'], 'missing')).toEqual([
      'A',
      'B',
    ]);
  });
});
