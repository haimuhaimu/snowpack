export function getTripReadiness(trip) {
  const result = {
    gear:{total:0,ready:0,pending:0,rental:0,skipped:0},
    checks:{total:0,ready:0,pending:0,skipped:0},
    pendingGear:[],rentals:[],checksToDo:[],
  };
  for (const item of trip?.items || []) {
    const check=item.category==='出发检查';
    const summary=check ? result.checks : result.gear;
    if (item.status==='skip') {
      summary.skipped++;
      continue;
    }
    summary.total++;
    if (item.status==='packed' || item.status==='wearing') {
      summary.ready++;
    } else if (check) {
      summary.pending++;
      result.checksToDo.push(item);
    } else if (item.status==='rental') {
      summary.rental++;
      result.rentals.push(item);
    } else {
      summary.pending++;
      if (item.status==='pending') result.pendingGear.push(item);
    }
  }
  return result;
}

// Compare the immutable add results before save/serialization. Catalog and
// scenario additions reuse untouched rows; a same-name custom entry also
// returns the edited row when its original status and quantity are retained.
export function packingAdditions(before,after,origin) {
  if (before.id!==after.id) return null;
  const previous=new Map(before.items.map(item=>[item.id,item]));
  const gear=[],checks=[];
  for (const item of after.items) {
    if (previous.get(item.id)===item) continue;
    (item.category==='出发检查' ? checks : gear).push(item.id);
  }
  if (!gear.length && !checks.length) return null;
  const [primary,secondary]=origin==='checks' ? [checks,gear] : [gear,checks];
  return {
    first:primary[0] ?? secondary[0],
    other:primary.length && secondary.length ? secondary[0] : null,
    gear:gear.length,checks:checks.length,
  };
}

export function packingViewFor(item) {
  const stage=item.category==='出发检查' ? 'checks' : item.status==='rental' ? 'rental' : 'pack';
  const filter=item.status==='skip' ? 'all' : ['packed','wearing'].includes(item.status) ? 'ready' : 'pending';
  return {stage,filter};
}
