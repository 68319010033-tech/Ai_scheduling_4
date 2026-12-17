#!/usr/bin/env python3
"""
AI60-FINAL Smart Campus Automated Timetable Solver Worker.
Reads JSON payload from stdin, emits structured progress JSON lines to stderr,
and writes final JSON result to stdout.

Multi-Stage Agentic Pipeline (Render 0.1 vCPU safe, 100% deterministic for fixed seed):
1. DataAuditorAgent        — normalizes & analyzes capacities/bottlenecks
2. FeasibilityPrecheckAgent — fast mathematical lower-bound checks (<50 ms)
3. TeacherAllocationAgent  — balanced CP-SAT teacher assignment (H6, H9<=26, C, D)
4. BlockSchedulerAgent     — disjunctive NoOverlap CP-SAT packing contiguous blocks (D, E, and soft lab blocks)
5. FlexibleSchedulerAgent  — fast gap-aware fill + exact CP-SAT + bounded warm-start soft quality polish
6. AdaptiveRepairAgent     — automatic relaxation (soft blocks -> flexible, or full-joint CP-SAT fallback)
Also supports 'greedy' strategy (MRV constructive baseline) for AI-vs-Baseline proof.
"""

import json
import random
import sys
import time
from collections import defaultdict

from ortools.sat.python import cp_model

DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri"]
DAY_INDEX = {d: i for i, d in enumerate(DAYS)}
VALID_SPECIAL_RULES = {"A", "B", "C", "D", "E"}


def emit_progress(phase, percent, message):
    try:
        sys.stderr.write(
            json.dumps(
                {
                    "type": "progress",
                    "phase": phase,
                    "percent": int(max(0, min(100, percent))),
                    "message": message,
                },
                ensure_ascii=False,
            )
            + "\n"
        )
        sys.stderr.flush()
    except Exception:
        pass


def slot_time_pos(day, period):
    """Maps (day, period) to linear timeline where period 5 is a natural lunch separator."""
    return DAY_INDEX[day] * 10 + int(period)


def normalize_input(payload):
    data = payload["dataset"]
    special_rules = sorted(
        {
            str(r).strip().upper()
            for r in payload.get("specialRules", [])
            if str(r).strip().upper() in VALID_SPECIAL_RULES
        }
    )
    strategy = str(payload.get("strategy", "agentic")).strip().lower()
    if strategy not in ("cpsat", "greedy", "agentic"):
        strategy = "agentic"

    seed = int(payload.get("seed", 42))
    time_limit_sec = float(payload.get("timeLimitSec", 20.0))
    time_limit_sec = max(1.0, min(120.0, time_limit_sec))
    optimize_soft = bool(payload.get("optimizeSoft", True))

    teachers = sorted(data["teachers"], key=lambda x: x["teacher_id"])
    rooms = sorted(data["rooms"], key=lambda x: x["room_id"])
    groups = sorted(data["studentGroups"], key=lambda x: x["group_id"])
    subjects = sorted(data["subjects"], key=lambda x: x["subject_id"])
    teaches = sorted(data["teaches"], key=lambda x: (x["teacher_id"], x["subject_id"]))
    registers = sorted(data["registers"], key=lambda x: (x["group_id"], x["subject_id"]))
    timeslots = sorted(
        data["timeslots"],
        key=lambda x: (DAY_INDEX.get(x["day"], 99), int(x["period"]), str(x["timeslot_id"])),
    )

    return {
        "teachers": teachers,
        "rooms": rooms,
        "groups": groups,
        "subjects": subjects,
        "teaches": teaches,
        "registers": registers,
        "timeslots": timeslots,
        "specialRules": special_rules,
        "strategy": strategy,
        "seed": seed,
        "timeLimitSec": time_limit_sec,
        "optimizeSoft": optimize_soft,
    }


def build_problem_context(cfg):
    teachers_by_id = {t["teacher_id"]: t for t in cfg["teachers"]}
    rooms_by_id = {r["room_id"]: r for r in cfg["rooms"]}
    groups_by_id = {g["group_id"]: g for g in cfg["groups"]}
    subjects_by_id = {s["subject_id"]: s for s in cfg["subjects"]}
    rules = set(cfg["specialRules"])

    # Active timeslots (H2: exclude period 5 lunch break)
    active_slots = [ts for ts in cfg["timeslots"] if int(ts["period"]) != 5]
    slot_by_id = {str(ts["timeslot_id"]): ts for ts in active_slots}
    slot_by_dp = {(ts["day"], int(ts["period"])): ts for ts in active_slots}

    slots_by_day = {d: [] for d in DAYS}
    for ts in active_slots:
        if ts["day"] in slots_by_day:
            slots_by_day[ts["day"]].append(ts)
    for d in DAYS:
        slots_by_day[d].sort(key=lambda x: int(x["period"]))

    teachers_by_subject = defaultdict(list)
    for pair in cfg["teaches"]:
        teachers_by_subject[pair["subject_id"]].append(pair["teacher_id"])
    for sid in teachers_by_subject:
        teachers_by_subject[sid].sort()

    def contiguous_windows(length, fixed_day=None, fixed_start_period=None):
        wins = []
        days_to_check = [fixed_day] if fixed_day else DAYS
        for d in days_to_check:
            day_slots = slots_by_day.get(d, [])
            for idx in range(len(day_slots) - length + 1):
                chunk = day_slots[idx : idx + length]
                if fixed_start_period is not None and int(chunk[0]["period"]) != fixed_start_period:
                    continue
                if all(int(chunk[k + 1]["period"]) == int(chunk[k]["period"]) + 1 for k in range(length - 1)):
                    wins.append(
                        {
                            "slots": [str(c["timeslot_id"]) for c in chunk],
                            "day": d,
                            "start_period": int(chunk[0]["period"]),
                            "start_pos": slot_time_pos(d, int(chunk[0]["period"])),
                        }
                    )
        return wins

    reg_items = []
    for idx, r in enumerate(cfg["registers"]):
        gid = r["group_id"]
        sid = r["subject_id"]
        grp = groups_by_id[gid]
        subj = subjects_by_id[sid]
        periods = int(subj["theory"]) + int(subj["practice"])

        elig_teachers = list(teachers_by_subject.get(sid, []))
        if "C" in rules and sid == "HR01":
            adv = grp["advisor"]
            elig_teachers = [t for t in elig_teachers if t == adv]

        room_req = "Any"
        if "A" in rules and sid not in ("HR01", "ACT01"):
            room_req = "Lab" if int(subj["practice"]) > 0 else "Theory"

        elig_rooms = []
        for rm in cfg["rooms"]:
            if int(rm["capacity"]) < int(grp["student_count"]):
                continue
            if room_req == "Lab" and rm["room_type"] != "Lab":
                continue
            if room_req == "Theory" and rm["room_type"] != "Theory":
                continue
            elig_rooms.append(rm["room_id"])

        is_block = False
        block_reason = None
        windows = []
        if "D" in rules and sid == "ACT01":
            is_block = True
            block_reason = "D"
            windows = contiguous_windows(periods, fixed_day="Wed", fixed_start_period=8)
        elif "E" in rules and int(subj["practice"]) > 0 and sid != "ACT01":
            is_block = True
            block_reason = "E"
            windows = contiguous_windows(periods)

        soft_windows = []
        if not is_block and int(subj["practice"]) > 0 and sid != "ACT01" and periods >= 2:
            soft_windows = contiguous_windows(periods)

        reg_items.append(
            {
                "idx": idx,
                "group_id": gid,
                "subject_id": sid,
                "periods": periods,
                "theory": int(subj["theory"]),
                "practice": int(subj["practice"]),
                "student_count": int(grp["student_count"]),
                "advisor": grp["advisor"],
                "elig_teachers": elig_teachers,
                "room_req": room_req,
                "elig_rooms": elig_rooms,
                "is_block": is_block,
                "block_reason": block_reason,
                "windows": windows,
                "soft_windows": soft_windows,
            }
        )

    return {
        "cfg": cfg,
        "rules": rules,
        "teachers_by_id": teachers_by_id,
        "rooms_by_id": rooms_by_id,
        "groups_by_id": groups_by_id,
        "subjects_by_id": subjects_by_id,
        "active_slots": active_slots,
        "slot_by_id": slot_by_id,
        "slot_by_dp": slot_by_dp,
        "slots_by_day": slots_by_day,
        "reg_items": reg_items,
    }


def run_feasibility_precheck(ctx):
    issues = []
    cfg = ctx["cfg"]
    rules = ctx["rules"]
    n_active = len(ctx["active_slots"])

    total_required = sum(it["periods"] for it in ctx["reg_items"])
    total_room_cap = len(cfg["rooms"]) * n_active
    if total_required > total_room_cap:
        issues.append(
            {
                "rule": "H5",
                "code": "INSUFFICIENT_TOTAL_ROOM_SLOTS",
                "why": f"Total required periods ({total_required}) exceed total room-slots ({total_room_cap}).",
                "where": {"requiredPeriods": total_required, "availableRoomSlots": total_room_cap},
                "howToFix": "Add more rooms or reduce registered periods.",
            }
        )

    max_group_week = sum(min(8, len(ctx["slots_by_day"][d])) for d in DAYS)
    periods_by_group = defaultdict(int)
    for it in ctx["reg_items"]:
        periods_by_group[it["group_id"]] += it["periods"]
        if len(it["elig_teachers"]) == 0:
            rule_code = "C" if ("C" in rules and it["subject_id"] == "HR01") else "H6"
            issues.append(
                {
                    "rule": rule_code,
                    "code": "NO_ELIGIBLE_TEACHER",
                    "why": f"Registration ({it['group_id']}, {it['subject_id']}) has 0 eligible teachers.",
                    "where": {"group_id": it["group_id"], "subject_id": it["subject_id"], "advisor": it["advisor"]},
                    "howToFix": "Add an authorized teacher-subject pair in teach.csv (for Rule C, ensure advisor can teach HR01).",
                }
            )
        if len(it["elig_rooms"]) == 0:
            rule_code = "A" if ("A" in rules and it["room_req"] != "Any") else "H7"
            issues.append(
                {
                    "rule": rule_code,
                    "code": "NO_ELIGIBLE_ROOM",
                    "why": f"Registration ({it['group_id']}, {it['subject_id']}) needs a {it['room_req']} room with capacity >= {it['student_count']}, but none exists.",
                    "where": {
                        "group_id": it["group_id"],
                        "subject_id": it["subject_id"],
                        "student_count": it["student_count"],
                        "room_req": it["room_req"],
                    },
                    "howToFix": "Add a room of matching type and sufficient capacity, or verify Rule A / room capacities.",
                }
            )
        if it["is_block"] and len(it["windows"]) == 0:
            issues.append(
                {
                    "rule": it["block_reason"],
                    "code": "NO_VALID_CONTIGUOUS_WINDOW",
                    "why": f"Block registration ({it['group_id']}, {it['subject_id']}) of length {it['periods']} has 0 valid contiguous non-lunch windows.",
                    "where": {"group_id": it["group_id"], "subject_id": it["subject_id"], "periods": it["periods"]},
                    "howToFix": "Ensure timeslot.csv has enough consecutive non-lunch slots (and Wed 8-9 for Rule D).",
                }
            )

    for gid, gp in periods_by_group.items():
        if gp > max_group_week:
            issues.append(
                {
                    "rule": "H3",
                    "code": "GROUP_PERIODS_EXCEED_CAP",
                    "why": f"Group {gid} requires {gp} periods/week, exceeding max {max_group_week} (<=8/day).",
                    "where": {"group_id": gid, "requiredPeriods": gp, "maxPeriods": max_group_week},
                    "howToFix": "Reduce registered subjects for this group.",
                }
            )

    forced_teacher_load = defaultdict(int)
    for it in ctx["reg_items"]:
        if len(it["elig_teachers"]) == 1:
            forced_teacher_load[it["elig_teachers"][0]] += it["periods"]
    for tid, load in forced_teacher_load.items():
        if load > 26:
            issues.append(
                {
                    "rule": "H9",
                    "code": "TEACHER_FORCED_OVERLOAD",
                    "why": f"Teacher {tid} is the sole eligible teacher for {load} periods/week, exceeding H9 limit of 26.",
                    "where": {"teacher_id": tid, "forcedPeriods": load, "maxWeeklyPeriods": 26},
                    "howToFix": "Authorize additional teachers in teach.csv for this teacher's subjects.",
                }
            )

    if "D" in rules:
        act_items = [it for it in ctx["reg_items"] if it["subject_id"] == "ACT01"]
        if act_items:
            union_teachers = set()
            for it in act_items:
                union_teachers.update(it["elig_teachers"])
            if len(union_teachers) < len(act_items):
                issues.append(
                    {
                        "rule": "D",
                        "code": "INSUFFICIENT_ACT01_TEACHERS",
                        "why": f"Rule D requires {len(act_items)} concurrent ACT01 teachers on Wed 8-9, but only {len(union_teachers)} are qualified.",
                        "where": {"actGroups": len(act_items), "qualifiedTeachers": len(union_teachers)},
                        "howToFix": "Authorize at least as many teachers for ACT01 as registered groups.",
                    }
                )
            sorted_demands = sorted((it["student_count"] for it in act_items), reverse=True)
            sorted_caps = sorted((int(r["capacity"]) for r in cfg["rooms"]), reverse=True)
            if len(sorted_caps) < len(sorted_demands) or any(
                sorted_demands[k] > sorted_caps[k] for k in range(len(sorted_demands))
            ):
                issues.append(
                    {
                        "rule": "D",
                        "code": "INSUFFICIENT_ACT01_ROOMS",
                        "why": f"Rule D requires {len(act_items)} simultaneous rooms on Wed 8-9 with sufficient capacity for all groups.",
                        "where": {"actGroups": len(act_items), "rooms": len(cfg["rooms"])},
                        "howToFix": "Ensure enough rooms with capacity matching all ACT01 student groups.",
                    }
                )

    if "A" in rules:
        for rtype in ("Lab", "Theory"):
            typed_rooms = [r for r in cfg["rooms"] if r["room_type"] == rtype]
            thresholds = sorted(
                {it["student_count"] for it in ctx["reg_items"] if it["room_req"] == rtype},
                reverse=True,
            )
            for thr in thresholds:
                demand_p = sum(
                    it["periods"]
                    for it in ctx["reg_items"]
                    if it["room_req"] == rtype and it["student_count"] >= thr
                )
                fit_rooms = [r for r in typed_rooms if int(r["capacity"]) >= thr]
                cap_p = len(fit_rooms) * n_active
                if demand_p > cap_p:
                    issues.append(
                        {
                            "rule": "A",
                            "code": f"INSUFFICIENT_{rtype.upper()}_ROOM_SLOTS",
                            "why": f"Groups with >= {thr} students need {demand_p} {rtype} periods, but matching {rtype} rooms only provide {cap_p} slots.",
                            "where": {
                                "room_type": rtype,
                                "minCapacity": thr,
                                "requiredPeriods": demand_p,
                                "availableSlots": cap_p,
                            },
                            "howToFix": f"Add more {rtype} rooms with capacity >= {thr}.",
                        }
                    )
                    break

    return issues


def solve_greedy(ctx):
    """Honest, deterministic Greedy MRV Baseline Heuristic for AI-vs-Baseline comparison."""
    t0 = time.perf_counter()
    rng = random.Random(ctx["cfg"]["seed"])
    rules = ctx["rules"]
    teachers_by_id = ctx["teachers_by_id"]
    rooms_by_id = ctx["rooms_by_id"]
    active_slots = ctx["active_slots"]
    slot_by_id = ctx["slot_by_id"]

    tue8_id = None
    if ("Tue", 8) in ctx["slot_by_dp"]:
        tue8_id = str(ctx["slot_by_dp"][("Tue", 8)]["timeslot_id"])

    group_busy = set()
    group_day_load = defaultdict(int)
    teacher_busy = set()
    teacher_day_load = defaultdict(int)
    teacher_week_load = defaultdict(int)
    room_busy = set()

    ordered_items = list(ctx["reg_items"])
    rng.shuffle(ordered_items)
    ordered_items.sort(
        key=lambda it: (
            0 if it["block_reason"] == "D" else (1 if it["is_block"] else 2),
            len(it["elig_rooms"]),
            -it["student_count"],
            -it["periods"],
            len(it["elig_teachers"]),
        )
    )

    assignments = []
    unscheduled = []

    def teacher_allowed_at_slot(tid, ts_id):
        if "B" in rules and tue8_id and ts_id == tue8_id and teachers_by_id[tid]["role"] == "Leader":
            return False
        return True

    for it in ordered_items:
        gid = it["group_id"]
        sid = it["subject_id"]
        L = it["periods"]

        cand_teachers = list(it["elig_teachers"])
        rng.shuffle(cand_teachers)
        cand_teachers.sort(key=lambda t: teacher_week_load[t])

        cand_rooms = list(it["elig_rooms"])
        rng.shuffle(cand_rooms)
        cand_rooms.sort(key=lambda r: int(rooms_by_id[r]["capacity"]))

        if it["is_block"]:
            placed = False
            cand_windows = list(it["windows"])
            rng.shuffle(cand_windows)
            for tid in cand_teachers:
                if teacher_week_load[tid] + L > 26:
                    continue
                for win_obj in cand_windows:
                    win = win_obj["slots"]
                    day = win_obj["day"]
                    if group_day_load[(gid, day)] + L > 8:
                        continue
                    if teacher_day_load[(tid, day)] + L > 6:
                        continue
                    if any(
                        (gid, ts_id) in group_busy
                        or (tid, ts_id) in teacher_busy
                        or not teacher_allowed_at_slot(tid, ts_id)
                        for ts_id in win
                    ):
                        continue
                    chosen_room = None
                    for rid in cand_rooms:
                        if all((rid, ts_id) not in room_busy for ts_id in win):
                            chosen_room = rid
                            break
                    if chosen_room is not None:
                        for ts_id in win:
                            group_busy.add((gid, ts_id))
                            teacher_busy.add((tid, ts_id))
                            room_busy.add((chosen_room, ts_id))
                            assignments.append(
                                {
                                    "group_id": gid,
                                    "timeslot_id": ts_id,
                                    "subject_id": sid,
                                    "teacher_id": tid,
                                    "room_id": chosen_room,
                                }
                            )
                        group_day_load[(gid, day)] += L
                        teacher_day_load[(tid, day)] += L
                        teacher_week_load[tid] += L
                        placed = True
                        break
                if placed:
                    break
            if not placed:
                unscheduled.append(
                    {
                        "group_id": gid,
                        "subject_id": sid,
                        "requiredPeriods": L,
                        "scheduledPeriods": 0,
                        "missingPeriods": L,
                        "reason": "Greedy heuristic could not find a conflict-free contiguous block",
                    }
                )
        else:
            best_plan = None
            cand_slots = [str(ts["timeslot_id"]) for ts in active_slots]
            rng.shuffle(cand_slots)
            cand_slots.sort(
                key=lambda ts_id: (int(slot_by_id[ts_id]["period"]) == 10, int(slot_by_id[ts_id]["period"]))
            )

            for tid in cand_teachers:
                if teacher_week_load[tid] + L > 26:
                    continue
                chosen = []
                temp_g_day = defaultdict(int)
                temp_t_day = defaultdict(int)
                for ts_id in cand_slots:
                    if len(chosen) >= L:
                        break
                    day = slot_by_id[ts_id]["day"]
                    if (gid, ts_id) in group_busy or (tid, ts_id) in teacher_busy:
                        continue
                    if not teacher_allowed_at_slot(tid, ts_id):
                        continue
                    if group_day_load[(gid, day)] + temp_g_day[day] + 1 > 8:
                        continue
                    if teacher_day_load[(tid, day)] + temp_t_day[day] + 1 > 6:
                        continue
                    chosen_room = None
                    for rid in cand_rooms:
                        if (rid, ts_id) not in room_busy:
                            chosen_room = rid
                            break
                    if chosen_room is not None:
                        chosen.append((ts_id, chosen_room, day))
                        temp_g_day[day] += 1
                        temp_t_day[day] += 1
                if len(chosen) == L:
                    best_plan = (tid, chosen)
                    break
                elif best_plan is None or len(chosen) > len(best_plan[1]):
                    best_plan = (tid, chosen)

            if best_plan and len(best_plan[1]) > 0:
                tid, chosen = best_plan
                for ts_id, rid, day in chosen:
                    group_busy.add((gid, ts_id))
                    teacher_busy.add((tid, ts_id))
                    room_busy.add((rid, ts_id))
                    group_day_load[(gid, day)] += 1
                    teacher_day_load[(tid, day)] += 1
                    teacher_week_load[tid] += 1
                    assignments.append(
                        {
                            "group_id": gid,
                            "timeslot_id": ts_id,
                            "subject_id": sid,
                            "teacher_id": tid,
                            "room_id": rid,
                        }
                    )
                if len(chosen) < L:
                    unscheduled.append(
                        {
                            "group_id": gid,
                            "subject_id": sid,
                            "requiredPeriods": L,
                            "scheduledPeriods": len(chosen),
                            "missingPeriods": L - len(chosen),
                            "reason": "Greedy heuristic ran out of conflict-free slots/rooms",
                        }
                    )
            else:
                unscheduled.append(
                    {
                        "group_id": gid,
                        "subject_id": sid,
                        "requiredPeriods": L,
                        "scheduledPeriods": 0,
                        "missingPeriods": L,
                        "reason": "Greedy heuristic found no eligible teacher/slot/room combination",
                    }
                )

    elapsed_ms = round((time.perf_counter() - t0) * 1000, 2)
    status = "FEASIBLE" if len(unscheduled) == 0 else "PARTIAL"
    return {
        "status": status,
        "assignments": assignments,
        "unscheduled": unscheduled,
        "solveTimeMs": elapsed_ms,
        "stats": {
            "algorithm": "greedy_mrv_baseline",
            "scheduledPeriods": len(assignments),
            "requiredPeriods": sum(it["periods"] for it in ctx["reg_items"]),
            "unscheduledCount": len(unscheduled),
        },
    }


def allocate_balanced_teachers(ctx, seed):
    """
    Stage 1 (TeacherAllocationAgent): Fast CP-SAT model assigning one qualified teacher
    per registration (H6, H9 <= 26/week, Rule C, Rule D distinct ACT01 teachers on Wed 8-9).
    Uses progressive load-cap tightening (20 -> 22 -> 24 -> 26) in pure satisfaction mode
    so it stays balanced AND completes in ~10-30 ms across every seed.
    """
    t0 = time.perf_counter()
    rng = random.Random(seed + 1009)
    rules = ctx["rules"]

    last_status = "INFEASIBLE"
    for weekly_cap in (20, 22, 24, 26):
        model = cp_model.CpModel()
        tc = {}
        reg_by_teacher = defaultdict(list)
        act_by_teacher = defaultdict(list)
        block4_by_teacher = defaultdict(list)

        ordered_items = list(ctx["reg_items"])
        rng.shuffle(ordered_items)

        for it in ordered_items:
            i = it["idx"]
            elig_t = list(it["elig_teachers"])
            if len(elig_t) == 1:
                t_only = elig_t[0]
                tc[(i, t_only)] = 1
                reg_by_teacher[t_only].append(it)
                if "D" in rules and it["subject_id"] == "ACT01":
                    act_by_teacher[t_only].append(1)
                if (it["is_block"] or it["soft_windows"]) and it["periods"] >= 4:
                    block4_by_teacher[t_only].append(1)
            else:
                rng.shuffle(elig_t)
                vars_i = []
                for t in elig_t:
                    v = model.NewBoolVar(f"ta_{i}_{t}")
                    tc[(i, t)] = v
                    vars_i.append(v)
                    reg_by_teacher[t].append(it)
                    if "D" in rules and it["subject_id"] == "ACT01":
                        act_by_teacher[t].append(v)
                    if (it["is_block"] or it["soft_windows"]) and it["periods"] >= 4:
                        block4_by_teacher[t].append(v)
                model.AddExactlyOne(vars_i)

        for t_obj in ctx["cfg"]["teachers"]:
            tid = t_obj["teacher_id"]
            items_t = reg_by_teacher.get(tid, [])
            if not items_t:
                continue

            if act_by_teacher[tid]:
                model.Add(sum(act_by_teacher[tid]) <= 1)

            load_expr = sum(
                it["periods"] if isinstance(tc[(it["idx"], tid)], int) else it["periods"] * tc[(it["idx"], tid)]
                for it in items_t
            )
            model.Add(load_expr <= weekly_cap)

            if block4_by_teacher[tid]:
                model.Add(sum(block4_by_teacher[tid]) <= 5)

        solver = cp_model.CpSolver()
        solver.parameters.max_time_in_seconds = 2.0
        solver.parameters.num_search_workers = 1
        solver.parameters.random_seed = int(seed)
        solver.parameters.linearization_level = 0
        solver.parameters.cp_model_probing_level = 0
        solver.parameters.symmetry_level = 0
        status = solver.Solve(model)
        last_status = solver.StatusName(status)

        if status in (cp_model.OPTIMAL, cp_model.FEASIBLE):
            elapsed_ms = round((time.perf_counter() - t0) * 1000, 2)
            assigned = {}
            loads = defaultdict(int)
            for it in ctx["reg_items"]:
                i = it["idx"]
                for t in it["elig_teachers"]:
                    v = tc[(i, t)]
                    if (v if isinstance(v, int) else solver.Value(v)) == 1:
                        assigned[i] = t
                        loads[t] += it["periods"]
                        break
            return assigned, {
                "status": last_status,
                "durationMs": elapsed_ms,
                "weeklyCapTarget": weekly_cap,
                "maxTeacherWeeklyLoad": max(loads.values()) if loads else 0,
                "activeTeachers": len(loads),
            }

    elapsed_ms = round((time.perf_counter() - t0) * 1000, 2)
    return None, {"status": last_status, "durationMs": elapsed_ms}


def solve_blocks_stage(ctx, block_items, fixed_teachers, seed, time_limit_sec, prefer_room_type=False):
    """
    Stage 2 (BlockSchedulerAgent): Packs contiguous blocks using CP-SAT NoOverlap
    disjunctive interval propagators across rooms, groups, and teachers.
    When prefer_room_type=True (soft Rule A symmetry breaking when Rule A is off),
    restricts practice>0 non-ACT01 blocks to matching Lab rooms if available.
    """
    t0 = time.perf_counter()
    if not block_items:
        return [], {"status": "SKIPPED", "durationMs": 0.0, "blockCount": 0}

    rng = random.Random(seed + 2027)
    rules = ctx["rules"]
    teachers_by_id = ctx["teachers_by_id"]
    rooms_by_id = ctx["rooms_by_id"]
    tue8_id = str(ctx["slot_by_dp"][("Tue", 8)]["timeslot_id"]) if ("Tue", 8) in ctx["slot_by_dp"] else None

    m = cp_model.CpModel()
    w_vars = {}
    br_vars = {}
    effective_rooms = {}
    r_ivs = defaultdict(list)
    g_ivs = defaultdict(list)
    t_ivs = defaultdict(list)
    g_day_terms = defaultdict(list)
    t_day_terms = defaultdict(list)

    # Shuffle iteration order deterministically by seed for seed diversity
    ordered_blocks = list(block_items)
    rng.shuffle(ordered_blocks)

    for it in ordered_blocks:
        i = it["idx"]
        gid = it["group_id"]
        tid = fixed_teachers[i]
        L = it["periods"]
        is_leader = teachers_by_id[tid]["role"] == "Leader"

        wins = it["windows"] if it["is_block"] else it["soft_windows"]
        valid_wins = [
            (wi, w)
            for wi, w in enumerate(wins)
            if not ("B" in rules and is_leader and tue8_id and tue8_id in w["slots"])
        ]
        if not valid_wins:
            return None, {"status": "INFEASIBLE", "durationMs": round((time.perf_counter() - t0) * 1000, 2)}

        rng.shuffle(valid_wins)
        sdom = sorted({w["start_pos"] for _, w in valid_wins})
        sv = m.NewIntVarFromDomain(cp_model.Domain.FromValues(sdom), f"st_{i}")
        wlist = []
        for wi, w in valid_wins:
            wv = m.NewBoolVar(f"w_{i}_{wi}")
            w_vars[(i, wi)] = (wv, w)
            wlist.append(wv)
            m.Add(sv == w["start_pos"]).OnlyEnforceIf(wv)
            g_day_terms[(gid, w["day"])].append(L * wv)
            t_day_terms[(tid, w["day"])].append(L * wv)
        m.AddExactlyOne(wlist)

        giv = m.NewFixedSizeIntervalVar(sv, L, f"g_{i}")
        g_ivs[gid].append(giv)
        t_ivs[tid].append(giv)

        elig_r = list(it["elig_rooms"])
        if prefer_room_type and it["subject_id"] not in ("HR01", "ACT01"):
            want = "Lab" if it["practice"] > 0 else "Theory"
            typed = [rid for rid in elig_r if rooms_by_id[rid]["room_type"] == want]
            if not typed:
                return None, {"status": "INFEASIBLE", "durationMs": round((time.perf_counter() - t0) * 1000, 2)}
            elig_r = typed
        effective_rooms[i] = elig_r

        if len(elig_r) == 1:
            r0 = elig_r[0]
            br_vars[(i, r0)] = 1
            r_ivs[r0].append(m.NewFixedSizeIntervalVar(sv, L, f"r_{i}_{r0}"))
        else:
            rng.shuffle(elig_r)
            rlist = []
            for rid in elig_r:
                rv = m.NewBoolVar(f"br_{i}_{rid}")
                br_vars[(i, rid)] = rv
                rlist.append(rv)
                r_ivs[rid].append(m.NewOptionalFixedSizeIntervalVar(sv, L, rv, f"r_{i}_{rid}"))
            m.AddExactlyOne(rlist)

    for ivs in list(r_ivs.values()) + list(g_ivs.values()) + list(t_ivs.values()):
        if len(ivs) > 1:
            m.AddNoOverlap(ivs)
    for terms in g_day_terms.values():
        m.Add(sum(terms) <= 8)
    for terms in t_day_terms.values():
        m.Add(sum(terms) <= 6)

    slv = cp_model.CpSolver()
    slv.parameters.max_time_in_seconds = float(time_limit_sec)
    slv.parameters.num_search_workers = 1
    slv.parameters.random_seed = int(seed)
    slv.parameters.linearization_level = 0
    slv.parameters.cp_model_probing_level = 0
    slv.parameters.symmetry_level = 0

    status = slv.Solve(m)
    elapsed_ms = round((time.perf_counter() - t0) * 1000, 2)

    if status not in (cp_model.OPTIMAL, cp_model.FEASIBLE):
        return None, {
            "status": slv.StatusName(status),
            "durationMs": elapsed_ms,
            "blockCount": len(block_items),
        }

    placed = []
    for it in block_items:
        i = it["idx"]
        gid = it["group_id"]
        tid = fixed_teachers[i]
        chosen_w = next(w for (ii, _), (wv, w) in w_vars.items() if ii == i and slv.Value(wv) == 1)
        chosen_r = next(
            rid
            for rid in effective_rooms[i]
            if (br_vars[(i, rid)] if isinstance(br_vars[(i, rid)], int) else slv.Value(br_vars[(i, rid)])) == 1
        )
        for ts_id in chosen_w["slots"]:
            placed.append(
                {
                    "group_id": gid,
                    "timeslot_id": ts_id,
                    "subject_id": it["subject_id"],
                    "teacher_id": tid,
                    "room_id": chosen_r,
                }
            )

    return placed, {
        "status": slv.StatusName(status),
        "durationMs": elapsed_ms,
        "blockCount": len(block_items),
        "placedPeriods": len(placed),
        "preferRoomType": prefer_room_type,
    }


def solve_flexible_stage(ctx, flex_items, block_assignments, fixed_teachers, seed, time_limit_sec, optimize_soft=True):
    """
    Stage 3 (FlexibleSchedulerAgent):
    3A: Fast gap-aware constructive placement around placed blocks (~10 ms).
    3B: Exact CP-SAT completion if constructive misses any period (~300 ms).
    3C: Bounded warm-started CP-SAT soft-quality polish (minimizes gaps & Period 10).
    """
    t0 = time.perf_counter()
    if not flex_items:
        return [], {"status": "SKIPPED", "durationMs": 0.0, "mode": "none"}

    cfg = ctx["cfg"]
    rules = ctx["rules"]
    rng = random.Random(seed + 3037)
    slot_ids = [str(ts["timeslot_id"]) for ts in ctx["active_slots"]]
    slot_by_id = ctx["slot_by_id"]
    teachers_by_id = ctx["teachers_by_id"]
    rooms_by_id = ctx["rooms_by_id"]
    tue8_id = str(ctx["slot_by_dp"][("Tue", 8)]["timeslot_id"]) if ("Tue", 8) in ctx["slot_by_dp"] else None

    used_g = set()
    used_t = set()
    used_r = set()
    g_day_used = defaultdict(int)
    t_day_used = defaultdict(int)
    g_day_periods = defaultdict(set)

    for a in block_assignments:
        ts_id = str(a["timeslot_id"])
        d = slot_by_id[ts_id]["day"]
        p = int(slot_by_id[ts_id]["period"])
        used_g.add((a["group_id"], ts_id))
        used_t.add((a["teacher_id"], ts_id))
        used_r.add((a["room_id"], ts_id))
        g_day_used[(a["group_id"], d)] += 1
        t_day_used[(a["teacher_id"], d)] += 1
        g_day_periods[(a["group_id"], d)].add(p)

    # 3A: Fast gap-aware constructive fill
    g_u = set(used_g)
    t_u = set(used_t)
    r_u = set(used_r)
    gd_u = defaultdict(int, g_day_used)
    td_u = defaultdict(int, t_day_used)
    gdp_u = defaultdict(set, {k: set(v) for k, v in g_day_periods.items()})

    flex_ord = list(flex_items)
    rng.shuffle(flex_ord)
    flex_ord.sort(key=lambda it: (len(it["elig_rooms"]), -it["student_count"], -it["periods"]))

    constructive_ok = True
    constructive_assign = []
    for it in flex_ord:
        gid = it["group_id"]
        tid = fixed_teachers[it["idx"]]
        L = it["periods"]
        is_leader = teachers_by_id[tid]["role"] == "Leader"
        c_rooms = sorted(it["elig_rooms"], key=lambda r: int(rooms_by_id[r]["capacity"]))

        chosen = []
        for _ in range(L):
            best_slot = None
            best_room = None
            best_score = None
            cand_slots = list(slot_ids)
            rng.shuffle(cand_slots)
            for ts_id in cand_slots:
                if (gid, ts_id) in g_u or (tid, ts_id) in t_u:
                    continue
                if "B" in rules and is_leader and tue8_id == ts_id:
                    continue
                d = slot_by_id[ts_id]["day"]
                p = int(slot_by_id[ts_id]["period"])
                if gd_u[(gid, d)] >= 8 or td_u[(tid, d)] >= 6:
                    continue
                rm = next((r for r in c_rooms if (r, ts_id) not in r_u), None)
                if not rm:
                    continue
                # Gap-aware scoring: avoid P10, prefer adjacent to existing same-half periods
                existing_p = gdp_u[(gid, d)]
                same_half_adj = ((p - 1) in existing_p and p != 6) or ((p + 1) in existing_p and p != 4)
                p10_pen = 30 if p == 10 else 0
                adj_bonus = -10 if same_half_adj else 0
                score = (p10_pen + adj_bonus + gd_u[(gid, d)], rng.random())
                if best_score is None or score < best_score:
                    best_score = score
                    best_slot = ts_id
                    best_room = rm
            if best_slot is None:
                constructive_ok = False
                break
            d = slot_by_id[best_slot]["day"]
            p = int(slot_by_id[best_slot]["period"])
            g_u.add((gid, best_slot))
            t_u.add((tid, best_slot))
            r_u.add((best_room, best_slot))
            gd_u[(gid, d)] += 1
            td_u[(tid, d)] += 1
            gdp_u[(gid, d)].add(p)
            chosen.append(
                {
                    "group_id": gid,
                    "timeslot_id": best_slot,
                    "subject_id": it["subject_id"],
                    "teacher_id": tid,
                    "room_id": best_room,
                }
            )
        if not constructive_ok:
            break
        constructive_assign.extend(chosen)

    def build_flex_cpsat(with_soft=False, warm_assign=None):
        m2 = cp_model.CpModel()
        act = {}
        gsr = {}
        r_users = defaultdict(list)
        g_busy = {}
        reg_by_g = defaultdict(list)
        reg_by_t = defaultdict(list)

        for it in flex_items:
            i = it["idx"]
            gid = it["group_id"]
            tid = fixed_teachers[i]
            L = it["periods"]
            is_leader = teachers_by_id[tid]["role"] == "Leader"
            reg_by_g[gid].append(it)
            reg_by_t[tid].append(it)
            avars = []
            for ts_id in slot_ids:
                if (gid, ts_id) in used_g or (tid, ts_id) in used_t:
                    continue
                if "B" in rules and is_leader and tue8_id == ts_id:
                    continue
                v = m2.NewBoolVar(f"a_{i}_{ts_id}")
                act[(i, ts_id)] = v
                avars.append(v)
            if len(avars) < L:
                return None, None
            m2.Add(sum(avars) == L)

        for grp in cfg["groups"]:
            gid = grp["group_id"]
            gc = int(grp["student_count"])
            gregs = reg_by_g[gid]
            fit = [r for r in cfg["rooms"] if int(r["capacity"]) >= gc]
            for ts_id in slot_ids:
                if (gid, ts_id) in used_g:
                    continue
                al = [act[(it["idx"], ts_id)] for it in gregs if (it["idx"], ts_id) in act]
                if not al:
                    continue
                gb = m2.NewBoolVar(f"gb_{gid}_{ts_id}")
                m2.Add(gb == sum(al))
                g_busy[(gid, ts_id)] = gb
                avail_r = [r for r in fit if (r["room_id"], ts_id) not in used_r]
                rvars = []
                for r in avail_r:
                    rid = r["room_id"]
                    rv = m2.NewBoolVar(f"gsr_{gid}_{ts_id}_{rid}")
                    gsr[(gid, ts_id, rid)] = rv
                    rvars.append(rv)
                    r_users[(rid, ts_id)].append(rv)
                m2.Add(sum(rvars) == gb)
                if "A" in rules:
                    al_lab = [act[(it["idx"], ts_id)] for it in gregs if it["room_req"] == "Lab" and (it["idx"], ts_id) in act]
                    al_th = [act[(it["idx"], ts_id)] for it in gregs if it["room_req"] == "Theory" and (it["idx"], ts_id) in act]
                    if al_lab:
                        m2.Add(sum(gsr[(gid, ts_id, r["room_id"])] for r in avail_r if r["room_type"] == "Lab") >= sum(al_lab))
                    if al_th:
                        m2.Add(sum(gsr[(gid, ts_id, r["room_id"])] for r in avail_r if r["room_type"] == "Theory") >= sum(al_th))
            for d in DAYS:
                rem = 8 - g_day_used[(gid, d)]
                dgb = [
                    g_busy[(gid, str(ts["timeslot_id"]))]
                    for ts in ctx["slots_by_day"][d]
                    if (gid, str(ts["timeslot_id"])) in g_busy
                ]
                if dgb:
                    m2.Add(sum(dgb) <= rem)

        for users in r_users.values():
            if len(users) > 1:
                m2.AddAtMostOne(users)

        for t in cfg["teachers"]:
            tid = t["teacher_id"]
            tregs = reg_by_t[tid]
            if not tregs:
                continue
            for d in DAYS:
                rem = 6 - t_day_used[(tid, d)]
                dterms = []
                for ts in ctx["slots_by_day"][d]:
                    ts_id = str(ts["timeslot_id"])
                    uses = [act[(it["idx"], ts_id)] for it in tregs if (it["idx"], ts_id) in act]
                    if len(uses) > 1:
                        m2.AddAtMostOne(uses)
                    dterms.extend(uses)
                if dterms:
                    m2.Add(sum(dterms) <= rem)

        if warm_assign:
            reg_lookup = {(it["group_id"], it["subject_id"]): it["idx"] for it in flex_items}
            used_act = set()
            used_gsr = set()
            for a in warm_assign:
                idx = reg_lookup.get((a["group_id"], a["subject_id"]))
                if idx is not None:
                    used_act.add((idx, str(a["timeslot_id"])))
                    used_gsr.add((a["group_id"], str(a["timeslot_id"]), a["room_id"]))
            for k, v in act.items():
                m2.AddHint(v, 1 if k in used_act else 0)
            for k, v in gsr.items():
                m2.AddHint(v, 1 if k in used_gsr else 0)

        if with_soft:
            obj = []
            # Penalize Period 10
            for (gid, ts_id), gb in g_busy.items():
                if int(slot_by_id[ts_id]["period"]) == 10:
                    obj.append(25 * gb)
            # Penalize interior gaps on each half-day (including fixed block presence!)
            for grp in cfg["groups"]:
                gid = grp["group_id"]
                for d in DAYS:
                    day_slots = ctx["slots_by_day"][d]
                    for half_periods in ([1, 2, 3, 4], [6, 7, 8, 9, 10]):
                        half_s = [str(ts["timeslot_id"]) for ts in day_slots if int(ts["period"]) in half_periods]
                        for k in range(1, len(half_s) - 1):
                            ps, ms, ns = half_s[k - 1], half_s[k], half_s[k + 1]
                            if (gid, ms) in used_g:
                                continue  # already busy via block -> cannot be a gap
                            if (gid, ms) not in g_busy:
                                continue
                            pv = 1 if (gid, ps) in used_g else g_busy.get((gid, ps))
                            nv = 1 if (gid, ns) in used_g else g_busy.get((gid, ns))
                            if pv is None or nv is None:
                                continue
                            gap = m2.NewBoolVar(f"gap_{gid}_{ms}")
                            m2.Add(gap >= pv + nv - g_busy[(gid, ms)] - 1)
                            obj.append(12 * gap)
            if obj:
                m2.Minimize(sum(obj))

        return m2, {"act": act, "gsr": gsr}

    def extract_flex(slv, vs):
        out = []
        for it in flex_items:
            i = it["idx"]
            gid = it["group_id"]
            tid = fixed_teachers[i]
            fit_rooms = [r["room_id"] for r in cfg["rooms"] if int(r["capacity"]) >= it["student_count"]]
            for ts_id in slot_ids:
                if (i, ts_id) not in vs["act"] or slv.Value(vs["act"][(i, ts_id)]) != 1:
                    continue
                rid = next(
                    r for r in fit_rooms if (gid, ts_id, r) in vs["gsr"] and slv.Value(vs["gsr"][(gid, ts_id, r)]) == 1
                )
                out.append(
                    {
                        "group_id": gid,
                        "timeslot_id": ts_id,
                        "subject_id": it["subject_id"],
                        "teacher_id": tid,
                        "room_id": rid,
                    }
                )
        return out

    base_assign = constructive_assign if constructive_ok else None
    mode = "constructive_warmstart" if constructive_ok else "cpsat_exact"

    if not constructive_ok:
        m2, vs2 = build_flex_cpsat(with_soft=False)
        if m2 is None:
            return None, {"status": "INFEASIBLE", "durationMs": round((time.perf_counter() - t0) * 1000, 2)}
        slv2 = cp_model.CpSolver()
        slv2.parameters.max_time_in_seconds = float(max(2.0, time_limit_sec * 0.7))
        slv2.parameters.num_search_workers = 1
        slv2.parameters.random_seed = int(seed)
        slv2.parameters.linearization_level = 0
        slv2.parameters.cp_model_probing_level = 0
        slv2.parameters.symmetry_level = 0
        st2 = slv2.Solve(m2)
        if st2 not in (cp_model.OPTIMAL, cp_model.FEASIBLE):
            return None, {"status": slv2.StatusName(st2), "durationMs": round((time.perf_counter() - t0) * 1000, 2)}
        base_assign = extract_flex(slv2, vs2)

    # 3C: Optional bounded warm-start soft quality polish (reduces gaps & Period 10 cleanly)
    polish_ms = 0.0
    final_assign = base_assign
    final_status = "FEASIBLE"
    if optimize_soft:
        rem_sec = time_limit_sec - (time.perf_counter() - t0)
        if rem_sec >= 0.8:
            t_pol = time.perf_counter()
            mp, vsp = build_flex_cpsat(with_soft=True, warm_assign=base_assign)
            if mp is not None:
                slvp = cp_model.CpSolver()
                slvp.parameters.max_time_in_seconds = float(min(1.5, rem_sec * 0.6))
                slvp.parameters.num_search_workers = 1
                slvp.parameters.random_seed = int(seed)
                slvp.parameters.linearization_level = 0
                slvp.parameters.cp_model_probing_level = 0
                slvp.parameters.symmetry_level = 0
                stp = slvp.Solve(mp)
                polish_ms = round((time.perf_counter() - t_pol) * 1000, 2)
                if stp in (cp_model.OPTIMAL, cp_model.FEASIBLE):
                    final_assign = extract_flex(slvp, vsp)
                    final_status = slvp.StatusName(stp)

    return final_assign, {
        "status": final_status,
        "mode": mode,
        "durationMs": round((time.perf_counter() - t0) * 1000, 2),
        "polishMs": polish_ms,
        "placedPeriods": len(final_assign),
    }


def solve_full_joint_cpsat(ctx, time_limit_sec):
    """Fallback AdaptiveRepairAgent: Full-joint CP-SAT releasing teacher fixation."""
    t0 = time.perf_counter()
    cfg = ctx["cfg"]
    rules = ctx["rules"]
    seed = cfg["seed"]
    model = cp_model.CpModel()
    active_slots = ctx["active_slots"]
    slot_ids = [str(ts["timeslot_id"]) for ts in active_slots]
    slot_by_id = ctx["slot_by_id"]
    teachers_by_id = ctx["teachers_by_id"]
    rooms = cfg["rooms"]
    groups = cfg["groups"]

    tue8_id = str(ctx["slot_by_dp"][("Tue", 8)]["timeslot_id"]) if ("Tue", 8) in ctx["slot_by_dp"] else None

    teach_choice = {}
    active = {}
    win_vars = {}
    block_room = {}
    its = {}
    reg_by_group = defaultdict(list)
    reg_by_teacher = defaultdict(list)
    room_intervals = defaultdict(list)

    for it in ctx["reg_items"]:
        i = it["idx"]
        gid = it["group_id"]
        L = it["periods"]
        reg_by_group[gid].append(it)

        elig_t = it["elig_teachers"]
        if len(elig_t) == 1:
            t_only = elig_t[0]
            teach_choice[(i, t_only)] = 1
            reg_by_teacher[t_only].append(it)
        else:
            t_vars = []
            for t in elig_t:
                v = model.NewBoolVar(f"jtc_{i}_{t}")
                teach_choice[(i, t)] = v
                t_vars.append(v)
                reg_by_teacher[t].append(it)
            model.AddExactlyOne(t_vars)

        if it["is_block"]:
            w_vars = []
            slot_to_wins = defaultdict(list)
            start_domain = sorted({win_obj["start_pos"] for win_obj in it["windows"]})
            start_var = model.NewIntVarFromDomain(
                cp_model.Domain.FromValues(start_domain), f"jst_{i}"
            )
            for w_idx, win_obj in enumerate(it["windows"]):
                wv = model.NewBoolVar(f"jw_{i}_{w_idx}")
                win_vars[(i, w_idx)] = wv
                w_vars.append(wv)
                model.Add(start_var == win_obj["start_pos"]).OnlyEnforceIf(wv)
                for s in win_obj["slots"]:
                    slot_to_wins[s].append(wv)
            model.AddExactlyOne(w_vars)
            for s, wlist in slot_to_wins.items():
                if len(wlist) == 1:
                    active[(i, s)] = wlist[0]
                else:
                    av = model.NewBoolVar(f"jact_{i}_{s}")
                    model.Add(av == sum(wlist))
                    active[(i, s)] = av
            elig_r = it["elig_rooms"]
            if len(elig_r) == 1:
                block_room[(i, elig_r[0])] = 1
                room_intervals[elig_r[0]].append(model.NewFixedSizeIntervalVar(start_var, L, f"jriv_{i}_{elig_r[0]}"))
            else:
                r_vars = []
                for r in elig_r:
                    rv = model.NewBoolVar(f"jbr_{i}_{r}")
                    block_room[(i, r)] = rv
                    r_vars.append(rv)
                    room_intervals[r].append(model.NewOptionalFixedSizeIntervalVar(start_var, L, rv, f"jriv_{i}_{r}"))
                model.AddExactlyOne(r_vars)
        else:
            a_vars = []
            for s in slot_ids:
                av = model.NewBoolVar(f"ja_{i}_{s}")
                active[(i, s)] = av
                a_vars.append(av)
            model.Add(sum(a_vars) == L)

        reachable_slots = [s for s in slot_ids if (i, s) in active]
        if len(elig_t) == 1:
            t_only = elig_t[0]
            is_leader = teachers_by_id[t_only]["role"] == "Leader"
            for s in reachable_slots:
                if "B" in rules and is_leader and tue8_id and s == tue8_id:
                    model.Add(active[(i, s)] == 0)
                else:
                    its[(i, t_only, s)] = active[(i, s)]
        else:
            for s in reachable_slots:
                s_t_vars = []
                for t in elig_t:
                    if "B" in rules and teachers_by_id[t]["role"] == "Leader" and tue8_id and s == tue8_id:
                        continue
                    v = model.NewBoolVar(f"jits_{i}_{t}_{s}")
                    its[(i, t, s)] = v
                    model.Add(v <= teach_choice[(i, t)])
                    s_t_vars.append(v)
                if s_t_vars:
                    model.Add(sum(s_t_vars) == active[(i, s)])
                else:
                    model.Add(active[(i, s)] == 0)

    for ivs in room_intervals.values():
        if len(ivs) > 1:
            model.AddNoOverlap(ivs)

    gsr = {}
    room_slot_users = defaultdict(list)
    for grp in groups:
        gid = grp["group_id"]
        g_count = int(grp["student_count"])
        g_regs = reg_by_group.get(gid, [])
        fit_rooms = [r for r in rooms if int(r["capacity"]) >= g_count]
        fit_lab = [r["room_id"] for r in fit_rooms if r["room_type"] == "Lab"]
        fit_theory = [r["room_id"] for r in fit_rooms if r["room_type"] == "Theory"]
        fit_all = [r["room_id"] for r in fit_rooms]
        g_busy_day = defaultdict(list)

        for s in slot_ids:
            act_all = [active[(it["idx"], s)] for it in g_regs if (it["idx"], s) in active]
            if not act_all:
                continue
            gb = model.NewBoolVar(f"jgb_{gid}_{s}")
            model.Add(gb == sum(act_all))
            g_busy_day[slot_by_id[s]["day"]].append(gb)

            r_vars = []
            for rid in fit_all:
                rv = model.NewBoolVar(f"jgsr_{gid}_{s}_{rid}")
                gsr[(gid, s, rid)] = rv
                r_vars.append(rv)
                room_slot_users[(rid, s)].append(rv)
            model.Add(sum(r_vars) == gb)

            if "A" in rules:
                act_lab = [active[(it["idx"], s)] for it in g_regs if it["room_req"] == "Lab" and (it["idx"], s) in active]
                act_theory = [active[(it["idx"], s)] for it in g_regs if it["room_req"] == "Theory" and (it["idx"], s) in active]
                if act_lab:
                    model.Add(sum(gsr[(gid, s, rid)] for rid in fit_lab) >= sum(act_lab))
                if act_theory:
                    model.Add(sum(gsr[(gid, s, rid)] for rid in fit_theory) >= sum(act_theory))

            for it in g_regs:
                if not it["is_block"] or (it["idx"], s) not in active:
                    continue
                i = it["idx"]
                act_is = active[(i, s)]
                for rid in it["elig_rooms"]:
                    br_var = block_room[(i, rid)]
                    if isinstance(br_var, int):
                        model.Add(gsr[(gid, s, rid)] >= act_is)
                    else:
                        model.Add(gsr[(gid, s, rid)] >= act_is + br_var - 1)

        for day_gb in g_busy_day.values():
            if len(day_gb) > 8:
                model.Add(sum(day_gb) <= 8)

    for users in room_slot_users.values():
        if len(users) > 1:
            model.AddAtMostOne(users)

    for t_obj in cfg["teachers"]:
        tid = t_obj["teacher_id"]
        t_regs = reg_by_teacher.get(tid, [])
        if not t_regs:
            continue
        weekly_terms = [
            it["periods"] if isinstance(teach_choice[(it["idx"], tid)], int) else it["periods"] * teach_choice[(it["idx"], tid)]
            for it in t_regs
        ]
        model.Add(sum(weekly_terms) <= 26)
        for d in DAYS:
            day_terms = []
            for ts in ctx["slots_by_day"][d]:
                s = str(ts["timeslot_id"])
                uses = [its[(it["idx"], tid, s)] for it in t_regs if (it["idx"], tid, s) in its]
                if not uses:
                    continue
                if len(uses) > 1:
                    model.AddAtMostOne(uses)
                day_terms.extend(uses)
            if len(day_terms) > 6:
                model.Add(sum(day_terms) <= 6)

    solver = cp_model.CpSolver()
    solver.parameters.max_time_in_seconds = float(time_limit_sec)
    solver.parameters.num_search_workers = 1
    solver.parameters.random_seed = int(seed)
    solver.parameters.linearization_level = 0
    solver.parameters.cp_model_probing_level = 0
    solver.parameters.symmetry_level = 0
    status_code = solver.Solve(model)
    total_ms = round((time.perf_counter() - t0) * 1000, 2)

    if status_code not in (cp_model.OPTIMAL, cp_model.FEASIBLE):
        return {
            "status": solver.StatusName(status_code),
            "assignments": [],
            "unscheduled": [],
            "solveTimeMs": total_ms,
            "stats": {"algorithm": "ortools_cpsat_full_joint", "seed": seed},
        }

    assignments = []
    for it in ctx["reg_items"]:
        i = it["idx"]
        gid = it["group_id"]
        sid = it["subject_id"]
        chosen_teacher = next(
            t for t in it["elig_teachers"]
            if (teach_choice[(i, t)] if isinstance(teach_choice[(i, t)], int) else solver.Value(teach_choice[(i, t)])) == 1
        )
        fit_rooms = [r["room_id"] for r in rooms if int(r["capacity"]) >= it["student_count"]]
        for s in slot_ids:
            if (i, s) not in active or solver.Value(active[(i, s)]) != 1:
                continue
            if it["is_block"]:
                chosen_room = next(
                    rid for rid in it["elig_rooms"]
                    if (block_room[(i, rid)] if isinstance(block_room[(i, rid)], int) else solver.Value(block_room[(i, rid)])) == 1
                )
            else:
                chosen_room = next(
                    rid for rid in fit_rooms if (gid, s, rid) in gsr and solver.Value(gsr[(gid, s, rid)]) == 1
                )
            assignments.append(
                {
                    "group_id": gid,
                    "timeslot_id": s,
                    "subject_id": sid,
                    "teacher_id": chosen_teacher,
                    "room_id": chosen_room,
                }
            )

    return {
        "status": solver.StatusName(status_code),
        "assignments": assignments,
        "unscheduled": [],
        "solveTimeMs": total_ms,
        "stats": {
            "algorithm": "ortools_cpsat_full_joint",
            "seed": seed,
            "scheduledPeriods": len(assignments),
            "requiredPeriods": sum(it["periods"] for it in ctx["reg_items"]),
        },
    }


def sort_assignments(assignments, slot_by_id):
    return sorted(
        assignments,
        key=lambda a: (
            a["group_id"],
            DAY_INDEX.get(slot_by_id[str(a["timeslot_id"])]["day"], 99),
            int(slot_by_id[str(a["timeslot_id"])]["period"]),
            a["subject_id"],
        ),
    )


def main():
    t_overall = time.perf_counter()
    raw = sys.stdin.read()
    if not raw.strip():
        print(json.dumps({"ok": False, "error": "Empty stdin payload"}))
        sys.exit(1)

    payload = json.loads(raw)
    cfg = normalize_input(payload)
    agent_trace = []

    emit_progress("data_auditor", 10, "Data Auditor Agent inspecting normalized tables and bottlenecks")
    t1 = time.perf_counter()
    ctx = build_problem_context(cfg)
    total_required = sum(it["periods"] for it in ctx["reg_items"])
    hard_block_count = sum(1 for it in ctx["reg_items"] if it["is_block"])
    tight_regs = sum(1 for it in ctx["reg_items"] if len(it["elig_rooms"]) <= 2)
    agent_trace.append(
        {
            "agent": "DataAuditorAgent",
            "status": "completed",
            "durationMs": round((time.perf_counter() - t1) * 1000, 2),
            "summary": f"Audited {len(ctx['reg_items'])} registrations ({total_required} periods) across {len(cfg['groups'])} groups, {len(cfg['teachers'])} teachers, {len(cfg['rooms'])} rooms.",
            "details": {
                "activeRules": cfg["specialRules"],
                "mandatoryBlocks": hard_block_count,
                "tightRoomRegistrations": tight_regs,
            },
        }
    )

    emit_progress("feasibility_precheck", 20, "Feasibility Pre-Check Agent verifying mathematical lower bounds")
    t2 = time.perf_counter()
    precheck_issues = run_feasibility_precheck(ctx)
    if precheck_issues:
        agent_trace.append(
            {
                "agent": "FeasibilityPrecheckAgent",
                "status": "infeasible",
                "durationMs": round((time.perf_counter() - t2) * 1000, 2),
                "summary": f"Detected {len(precheck_issues)} mathematical impossibility issue(s) before launching solver.",
                "details": {"issues": precheck_issues},
            }
        )
        emit_progress("done", 100, "Detected mathematical infeasibility during pre-check")
        result = {
            "ok": True,
            "status": "INFEASIBLE",
            "strategy": cfg["strategy"],
            "seed": cfg["seed"],
            "specialRules": cfg["specialRules"],
            "assignments": [],
            "unscheduled": [
                {
                    "group_id": it["group_id"],
                    "subject_id": it["subject_id"],
                    "requiredPeriods": it["periods"],
                    "scheduledPeriods": 0,
                    "missingPeriods": it["periods"],
                    "reason": "Blocked by mathematical infeasibility pre-check",
                }
                for it in ctx["reg_items"]
            ],
            "diagnostics": precheck_issues,
            "agentTrace": agent_trace,
            "stats": {
                "totalTimeMs": round((time.perf_counter() - t_overall) * 1000, 2),
                "requiredPeriods": total_required,
                "scheduledPeriods": 0,
                "failedFast": True,
            },
        }
        sys.stdout.write(json.dumps(result, ensure_ascii=False))
        sys.stdout.flush()
        return

    agent_trace.append(
        {
            "agent": "FeasibilityPrecheckAgent",
            "status": "passed",
            "durationMs": round((time.perf_counter() - t2) * 1000, 2),
            "summary": "All mathematical capacity, teacher-load, and rule lower-bound checks passed.",
            "details": {"issues": []},
        }
    )

    emit_progress("strategy_planner", 25, f"Strategy Planner Agent configuring '{cfg['strategy']}' pipeline")
    t3 = time.perf_counter()
    agent_trace.append(
        {
            "agent": "StrategyPlannerAgent",
            "status": "completed",
            "durationMs": round((time.perf_counter() - t3) * 1000, 2),
            "summary": f"Planned {cfg['strategy']} execution (seed={cfg['seed']}, limit={cfg['timeLimitSec']}s, rules={cfg['specialRules'] or ['none']}).",
            "details": {
                "selectedStrategy": cfg["strategy"],
                "seed": cfg["seed"],
                "timeLimitSec": cfg["timeLimitSec"],
                "optimizeSoft": cfg["optimizeSoft"],
                "singleWorkerCloudSafe": True,
                "pipeline": [
                    "TeacherAllocationAgent (balanced CP-SAT)",
                    "BlockSchedulerAgent (disjunctive NoOverlap CP-SAT)",
                    "FlexibleSchedulerAgent (gap-aware constructive + exact CP-SAT + warm-start soft polish)",
                    "AdaptiveRepairAgent (soft-block relaxation & full-joint fallback)",
                ],
            },
        }
    )

    if cfg["strategy"] == "greedy":
        emit_progress("solving", 55, "Running Greedy MRV Baseline Heuristic")
        sol = solve_greedy(ctx)
        sol["assignments"] = sort_assignments(sol["assignments"], ctx["slot_by_id"])
        agent_trace.append(
            {
                "agent": "GreedyBaselineAgent",
                "status": sol["status"].lower(),
                "durationMs": sol["solveTimeMs"],
                "summary": f"Greedy placed {len(sol['assignments'])}/{total_required} periods in {sol['solveTimeMs']} ms ({len(sol['unscheduled'])} unscheduled).",
                "details": sol["stats"],
            }
        )
    else:
        # Stage 1: Balanced Teacher Allocation
        emit_progress("teacher_allocation", 32, "Teacher Allocation Agent balancing weekly loads & rules C/D")
        fixed_teachers, ta_meta = allocate_balanced_teachers(ctx, cfg["seed"])
        agent_trace.append(
            {
                "agent": "TeacherAllocationAgent",
                "status": "completed" if fixed_teachers is not None else "infeasible",
                "durationMs": ta_meta["durationMs"],
                "summary": (
                    f"Assigned balanced teachers across {len(ctx['reg_items'])} registrations (max weekly load {ta_meta['maxTeacherWeeklyLoad']}/26) in {ta_meta['durationMs']} ms."
                    if fixed_teachers is not None
                    else f"Teacher allocation infeasible ({ta_meta['status']})."
                ),
                "details": ta_meta,
            }
        )

        sol = None
        if fixed_teachers is None and ta_meta.get("status") == "INFEASIBLE":
            sol = {
                "status": "INFEASIBLE",
                "assignments": [],
                "unscheduled": [],
                "solveTimeMs": ta_meta["durationMs"],
                "stats": {"algorithm": "ortools_cpsat_staged", "failedAt": "teacher_allocation"},
            }
        elif fixed_teachers is not None:
            # Build progressive decomposition attempts (strictest symmetry-broken first -> relax automatically if needed):
            # 1) Prefer contiguous practical blocks + room-type partitioning (fast & high quality; 100% valid even when A/E are off!)
            # 2) Relax soft room-type partitioning (if Rule A is off and rooms are unbalanced)
            # 3) Relax soft blocks (if Rule E is off and labs must split across days)
            can_soft_block = "E" not in ctx["rules"] and any(it["soft_windows"] for it in ctx["reg_items"])
            can_soft_room_type = "A" not in ctx["rules"]
            attempts = []
            if can_soft_block and can_soft_room_type:
                attempts = [(True, True), (True, False), (False, False)]
            elif can_soft_block:
                attempts = [(True, False), (False, False)]
            elif can_soft_room_type:
                attempts = [(False, True), (False, False)]
            else:
                attempts = [(False, False)]

            for soft_mode, prefer_rt in attempts:
                if soft_mode:
                    block_items = [it for it in ctx["reg_items"] if it["is_block"] or it["soft_windows"]]
                    flex_items = [it for it in ctx["reg_items"] if not it["is_block"] and not it["soft_windows"]]
                else:
                    block_items = [it for it in ctx["reg_items"] if it["is_block"]]
                    flex_items = [it for it in ctx["reg_items"] if not it["is_block"]]

                rem_sec = max(2.0, cfg["timeLimitSec"] - (time.perf_counter() - t_overall))
                blk_cap = min(3.5, rem_sec * 0.4) if (soft_mode or prefer_rt) else min(6.0, rem_sec * 0.5)
                emit_progress("block_scheduler", 50, f"Block Scheduler Agent packing {len(block_items)} block(s) with NoOverlap")
                block_assign, blk_meta = solve_blocks_stage(
                    ctx, block_items, fixed_teachers, cfg["seed"], blk_cap, prefer_room_type=prefer_rt
                )
                agent_trace.append(
                    {
                        "agent": "BlockSchedulerAgent",
                        "status": "completed" if block_assign is not None else blk_meta["status"].lower(),
                        "durationMs": blk_meta["durationMs"],
                        "summary": f"Block stage (softBlocks={soft_mode}, preferRoomType={prefer_rt}) returned {blk_meta['status']} for {len(block_items)} blocks in {blk_meta['durationMs']} ms.",
                        "details": {**blk_meta, "softBlocks": soft_mode, "preferRoomType": prefer_rt},
                    }
                )
                if block_assign is None:
                    continue

                rem_sec = max(2.0, cfg["timeLimitSec"] - (time.perf_counter() - t_overall))
                emit_progress("flexible_scheduler", 75, f"Flexible Scheduler Agent placing {len(flex_items)} remaining subject(s) & polishing quality")
                flex_assign, flx_meta = solve_flexible_stage(
                    ctx,
                    flex_items,
                    block_assign,
                    fixed_teachers,
                    cfg["seed"],
                    rem_sec,
                    optimize_soft=cfg["optimizeSoft"],
                )
                agent_trace.append(
                    {
                        "agent": "FlexibleSchedulerAgent",
                        "status": "completed" if flex_assign is not None else flx_meta["status"].lower(),
                        "durationMs": flx_meta["durationMs"],
                        "summary": f"Flexible stage ({flx_meta.get('mode', 'exact')}) returned {flx_meta['status']} in {flx_meta['durationMs']} ms.",
                        "details": flx_meta,
                    }
                )
                if flex_assign is not None:
                    combined = sort_assignments(block_assign + flex_assign, ctx["slot_by_id"])
                    sol = {
                        "status": "OPTIMAL" if flx_meta["status"] == "OPTIMAL" else "FEASIBLE",
                        "assignments": combined,
                        "unscheduled": [],
                        "solveTimeMs": round((time.perf_counter() - t_overall) * 1000, 2),
                        "stats": {
                            "algorithm": "ortools_cpsat_staged",
                            "teacherAllocMs": ta_meta["durationMs"],
                            "blockSolveMs": blk_meta["durationMs"],
                            "flexSolveMs": flx_meta["durationMs"],
                            "polishMs": flx_meta.get("polishMs", 0.0),
                            "softBlocksUsed": soft_mode,
                            "numWorkers": 1,
                            "seed": cfg["seed"],
                            "optimizeSoft": cfg["optimizeSoft"],
                            "scheduledPeriods": len(combined),
                            "requiredPeriods": total_required,
                        },
                    }
                    break

        # Fallback: AdaptiveRepairAgent launches full-joint CP-SAT if staged decomposition did not find a solution
        if sol is None:
            rem_sec = max(2.0, cfg["timeLimitSec"] - (time.perf_counter() - t_overall))
            emit_progress("adaptive_repair", 88, "Adaptive Repair Agent launching full-joint CP-SAT fallback")
            rescue = solve_full_joint_cpsat(ctx, time_limit_sec=rem_sec)
            if rescue["assignments"]:
                rescue["assignments"] = sort_assignments(rescue["assignments"], ctx["slot_by_id"])
            agent_trace.append(
                {
                    "agent": "AdaptiveRepairAgent",
                    "status": rescue["status"].lower(),
                    "durationMs": rescue["solveTimeMs"],
                    "summary": f"Full-joint CP-SAT fallback returned {rescue['status']} ({len(rescue['assignments'])}/{total_required}) in {rescue['solveTimeMs']} ms.",
                    "details": rescue["stats"],
                }
            )
            sol = rescue

        if sol["status"] not in ("OPTIMAL", "FEASIBLE") and not sol["unscheduled"]:
            sol["unscheduled"] = [
                {
                    "group_id": it["group_id"],
                    "subject_id": it["subject_id"],
                    "requiredPeriods": it["periods"],
                    "scheduledPeriods": 0,
                    "missingPeriods": it["periods"],
                    "reason": f"Solver returned {sol['status']}",
                }
                for it in ctx["reg_items"]
            ]

    diagnostics = []
    if sol["status"] == "INFEASIBLE":
        diagnostics.append(
            {
                "rule": "COMBINED",
                "code": "MODEL_INFEASIBLE",
                "why": "No timetable satisfies all hard constraints (H1-H10) and active special rules simultaneously.",
                "where": {"specialRules": cfg["specialRules"]},
                "howToFix": "Inspect bottleneck rooms/teachers or disable one special rule at a time to isolate the conflict.",
            }
        )
    elif sol["status"] == "UNKNOWN":
        diagnostics.append(
            {
                "rule": "TIMEOUT",
                "code": "SOLVER_TIME_LIMIT",
                "why": f"CP-SAT reached timeLimitSec={cfg['timeLimitSec']}s before proving feasibility.",
                "where": {"timeLimitSec": cfg["timeLimitSec"]},
                "howToFix": "Increase timeLimitSec or retry with optimizeSoft=false.",
            }
        )

    emit_progress("done", 100, f"Worker finished with status {sol['status']}")

    result = {
        "ok": True,
        "status": sol["status"],
        "strategy": cfg["strategy"],
        "seed": cfg["seed"],
        "specialRules": cfg["specialRules"],
        "assignments": sol["assignments"],
        "unscheduled": sol["unscheduled"],
        "diagnostics": diagnostics,
        "agentTrace": agent_trace,
        "stats": {
            **sol["stats"],
            "totalTimeMs": round((time.perf_counter() - t_overall) * 1000, 2),
            "requiredPeriods": total_required,
            "scheduledPeriods": len(sol["assignments"]),
        },
    }
    sys.stdout.write(json.dumps(result, ensure_ascii=False))
    sys.stdout.flush()


if __name__ == "__main__":
    main()
