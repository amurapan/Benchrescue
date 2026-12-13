"""Independent finite check of the supplied eight-test, all-hard-deadline example.

Enumerate which assignments change, in order of subset size. For each subset
try compatible equipment, operators and start slots directly. This code never
imports or calls the product's TypeScript solver, impact routine or validator.
It checks minimum change counts, not secondary tie-breaking objectives.
"""
import hashlib
import json
from itertools import combinations, product
from pathlib import Path

root = Path(__file__).resolve().parent.parent / 'docs' / 'evidence'
source = root / 'outage-study.json'
report = json.loads(source.read_text())
lab = report['input']
jobs = {j['id']: j for j in lab['jobs']}
resources = {e['id']: e for e in lab['equipment']}
operators = {o['id']: o for o in lab['operators']}
assert len(jobs) == 8 and len(resources) == 3 and len(operators) == 2
assert lab['slotMinutes'] == 30 and lab['horizonMinutes'] == 1920
assert all(j['deadlineType'] == 'hard' and not j['frozen'] for j in jobs.values())
assert all(not e['downtime'] for e in resources.values())
assert len(report['cases']) == 234


def triple(a):
    return a['start'], a['equipmentId'], a['operatorId']


def inside(windows, start, end):
    return any(w['start'] <= start and end <= w['end'] for w in windows)


def candidates(j):
    for start, eq, op in product(range(0, 1920, 30), j['equipmentIds'], operators):
        end = start + j['duration']
        if start < j['release'] or end > min(j['deadline'], 1920):
            continue
        e, o = resources[eq], operators[op]
        if not inside(e['availability'], start, end) or not inside(o['availability'], start, end):
            continue
        if e.get('calibrationUntil', 1920) < end:
            continue
        skills = {skill['name'] for skill in o['skills'] if skill.get('validUntil', 1920) >= end}
        if set(j['requiredSkills']) <= skills:
            yield start, eq, op


base = {k: triple(j['baseline']) for k, j in jobs.items()}
domains = {k: list(candidates(j)) for k, j in jobs.items()}
assert all(b in domains[k] for k, b in base.items())


def compatible(k, a, assigned):
    start, equipment, person = a
    finish = start + jobs[k]['duration']
    for other, (t, e, o) in assigned.items():
        f = t + jobs[other]['duration']
        if max(start, t) < min(finish, f) and (equipment == e or person == o):
            return False
        if other in jobs[k]['dependencies'] and f > start:
            return False
        if k in jobs[other]['dependencies'] and finish > t:
            return False
    return True


def feasible(allowed, free):
    plan = {k: v for k, v in base.items() if k not in free}
    ordered = sorted(free, key=lambda k: (len(allowed[k]), k))

    def place(i):
        if i == len(ordered):
            return True
        k = ordered[i]
        for choice in allowed[k]:
            if choice != base[k] and compatible(k, choice, plan):
                plan[k] = choice
                if place(i + 1):
                    return True
                del plan[k]
        return False

    return place(0)


def minimum(allowed, direct):
    remaining = [k for k in jobs if k not in direct]
    for count in range(len(remaining) + 1):
        for extras in combinations(remaining, count):
            if feasible(allowed, direct | set(extras)):
                return len(direct) + count
    return None


for k, b in base.items():
    assert compatible(k, b, {p: a for p, a in base.items() if p != k})
expected = {(r, day + t, duration) for r in resources for day in (0, 1440)
            for duration in (60, 120, 180) for t in range(0, 481 - duration, 30)}
verified = {'unaffected': 0, 'direct-sufficient': 0, 'wider-change-required': 0, 'infeasible': 0}
examined = 0
for case in report['cases']:
    r, t, duration = case['equipmentId'], case['startOffset'], case['duration']
    expected.remove((r, t, duration))
    allowed = {k: [a for a in choices if a[1] != r or a[0] + jobs[k]['duration'] <= t or a[0] >= t + duration]
               for k, choices in domains.items()}
    direct = {k for k in jobs if base[k] not in allowed[k]}
    assert set(case['direct']) == {jobs[k]['issueKey'] for k in direct}
    best = minimum(allowed, direct)
    answer = ('unaffected' if not direct else 'infeasible' if best is None else
              'direct-sufficient' if best == len(direct) else 'wider-change-required')
    assert answer == case['outcome'], (r, t, duration, answer, case['outcome'])
    verified[answer] += 1
    for label, target in [('limited', best if best == len(direct) else None), ('flexible', best)]:
        result = case[label]
        assert result['changeCount'] == target, (case, target)
        if target is None:
            assert result['status'] == 'INFEASIBLE'
            continue
        plan = dict(base)
        assert len(result['changes']) == target
        for item in result['changes']:
            k = next(k for k, j in jobs.items() if j['issueKey'] == item['test'])
            plan[k] = item['start'], item['equipment'], item['operator']
            if label == 'limited':
                assert k in direct
        assert sum(plan[k] != base[k] for k in jobs) == target
        for k, a in plan.items():
            assert a in allowed[k] and compatible(k, a, {p: b for p, b in plan.items() if p != k})
        examined += 1
assert not expected and verified == report['summary']['counts']
out = {
    'sourceSHA256': hashlib.sha256(source.read_bytes()).hexdigest(),
    'outageWindows': sum(verified.values()), 'solverCallsChecked': 2 * sum(verified.values()),
    'assignmentSetsChecked': examined, 'counts': verified,
    'scope': 'One all-hard-deadline fixture, half-hour grid. Feasibility and the minimum number of changed assignments were checked with an independent Python subset enumeration. Secondary cost ordering, Jira runtime and customer benefit are outside this check.'
}
(root / 'outage-cross-check.json').write_text(json.dumps(out, indent=2) + '\n')
print(json.dumps(out, indent=2))
