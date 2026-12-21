import json, urllib.request, urllib.error, urllib.parse, sys, http.cookiejar

BASE = 'http://127.0.0.1:3000'
TEST_USERNAME = 'apitest'
TEST_PASSWORD = 'ApiTest2026!'
# 统一携带会话 cookie 与 CSRF 头（后端对写操作有校验）
_cookiejar = http.cookiejar.CookieJar()
_opener = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(_cookiejar))

def call(method, path, body=None, raw=False):
    url = BASE + path
    data = None
    headers = {'X-Requested-With': 'XMLHttpRequest'}
    if body is not None:
        data = json.dumps(body).encode('utf-8')
        headers['Content-Type'] = 'application/json'
    req = urllib.request.Request(url, data=data, headers=headers, method=method)
    try:
        with _opener.open(req) as r:
            content = r.read()
            if raw:
                return r.status, r.headers.get('Content-Type'), content
            return r.status, json.loads(content.decode('utf-8')) if content else None
    except urllib.error.HTTPError as e:
        body = e.read().decode('utf-8', 'replace')
        return (e.code, None, body) if raw else (e.code, body)

def ensure_unlocked():
    """测试前确保处于解锁态：未设密码则设置测试密码，已设密码则用测试密码解锁。"""
    st, s = call('GET', '/api/auth/status')
    assert st == 200, f'auth/status 异常: {st} {s}'
    if s.get('has_password'):
        if not s.get('unlocked'):
            st, r = call('POST', '/api/auth/unlock', {'username': s.get('username') or TEST_USERNAME, 'password': TEST_PASSWORD})
            assert st == 200, f'解锁失败: {st} {r}'
    else:
        st, r = call('POST', '/api/auth/setup', {'username': TEST_USERNAME, 'password': TEST_PASSWORD})
        assert st == 200, f'设置账号密码失败: {st} {r}'
        st, r = call('POST', '/api/auth/unlock', {'username': TEST_USERNAME, 'password': TEST_PASSWORD})
        assert st == 200, f'解锁失败: {st} {r}'

ok = 0
fail = 0
def check(name, cond, extra=''):
    global ok, fail
    if cond:
        ok += 1
        print(f'PASS  {name}')
    else:
        fail += 1
        print(f'FAIL  {name}  {extra}')

# 0. 认证：解锁后所有业务接口可用
ensure_unlocked()

# 1. static & SPA fallback
st, ct, body = call('GET', '/', raw=True)
check('GET / serves index.html', st == 200 and b'<div id="root">' in body)
st, ct, body = call('GET', '/attendance', raw=True)
check('SPA fallback /attendance', st == 200 and b'<div id="root">' in body)
st, ct, body = call('GET', '/api/nope', raw=True)
check('unknown api 404 json', st == 404)

# 2. employees
st, emp = call('POST', '/api/employees', {'name': '测试员工', 'note': '临时'})
check('create employee', st == 200 and emp['id'] > 0 and emp['name'] == '测试员工', emp)
eid = emp['id']
st, emp2 = call('PUT', f'/api/employees/{eid}', {'name': '测试员工2', 'active': False})
check('update employee', st == 200 and emp2['name'] == '测试员工2' and emp2['active'] == 0, emp2)
st, lst = call('GET', '/api/employees')
check('inactive hidden by default', all(e['id'] != eid for e in lst))
st, lst = call('GET', '/api/employees?all=1')
check('inactive visible with all=1', any(e['id'] == eid for e in lst))
st, r = call('POST', '/api/employees', {'name': '  '})
check('employee empty name rejected', st == 400, r)

# 3. attendance upsert / batch
d = '2026-12-18'
st, a1 = call('POST', '/api/attendance', {'employee_id': eid, 'date': d, 'status': '迟到', 'note': '堵车'})
check('upsert attendance create', st == 200 and a1['status'] == '迟到', a1)
st, a2 = call('POST', '/api/attendance', {'employee_id': eid, 'date': d, 'status': '出勤', 'note': ''})
check('upsert attendance same day returns same id', st == 200 and a2['id'] == a1['id'] and a2['status'] == '出勤', a2)
st, rows = call('GET', f'/api/attendance?employee_id={eid}&start={d}&end={d}')
check('only one record per day', len(rows) == 1, rows)

st, r = call('POST', '/api/attendance/batch', {'employee_ids': [eid], 'start_date': '2026-12-14', 'end_date': '2026-12-18', 'status': '休班', 'note': '批量测试', 'weekdays_only': True, 'overwrite': True})
check('batch weekdays only -> 5 days', st == 200 and r['affected'] == 5, r)
st, r2 = call('POST', '/api/attendance/batch', {'employee_ids': [eid], 'start_date': '2026-12-14', 'end_date': '2026-12-18', 'status': '出勤', 'overwrite': False})
check('batch skip existing -> skipped 5', st == 200 and r2['affected'] == 0 and r2['skipped'] == 5, r2)

st, upd = call('PUT', f"/api/attendance/{a1['id']}", {'status': '迟到', 'note': '有事'})
check('update attendance', st == 200 and upd['status'] == '迟到', upd)
st, r = call('POST', '/api/attendance', {'employee_id': eid, 'date': d, 'status': '早退'})
check('removed status 早退 rejected', st == 400, r)
st, r = call('POST', '/api/attendance', {'employee_id': eid, 'date': d, 'status': '缺勤'})
check('removed status 缺勤 rejected', st == 400, r)
st, r = call('POST', '/api/attendance', {'employee_id': eid, 'date': d, 'status': '不存在'})
check('invalid status rejected', st == 400, r)

# 4. leaves with sync
st, lv = call('POST', '/api/leaves', {'employee_id': eid, 'type': '年假', 'start_date': '2026-12-16', 'end_date': '2026-12-17', 'note': '测试年假', 'sync': True})
check('create leave auto days=2', st == 200 and lv['days'] == 2, lv)
lid = lv['id']
st, rows = call('GET', f'/api/attendance?employee_id={eid}&start=2026-12-16&end=2026-12-17')
check('leave sync marks attendance as 请假', len(rows) == 2 and all(x['status'] == '请假' for x in rows), rows)
st, lv2 = call('PUT', f'/api/leaves/{lid}', {'days': 1.5, 'note': '改半天'})
check('update leave days', st == 200 and lv2['days'] == 1.5, lv2)
st, r = call('POST', '/api/leaves', {'employee_id': eid, 'type': '年假', 'start_date': '2026-12-18', 'end_date': '2026-12-15'})
check('leave bad dates rejected', st == 400, r)
st, r = call('DELETE', f'/api/leaves/{lid}')
check('delete leave', st == 200 and r.get('ok'))
st, rows = call('GET', f'/api/attendance?employee_id={eid}&start=2026-12-16&end=2026-12-17')
check('auto-marked attendance removed after leave delete', len(rows) == 0, rows)

# 5. complaints（客户投诉员工：客户 / 员工 / 日期 / 事由 / 备注）
st, c = call('POST', '/api/complaints', {'customer_name': '测试客户', 'employee_id': eid, 'happened_at': '2026-12-18', 'content': '服务态度问题测试', 'note': '已跟进'})
check('create complaint', st == 200 and c['employee_id'] == eid and c['employee_name'] == '测试员工2' and c['note'] == '已跟进', c)
cid = c['id']
st, c2 = call('PUT', f'/api/complaints/{cid}', {'note': '已解决', 'content': '服务态度问题测试（改）'})
check('update complaint', st == 200 and c2['note'] == '已解决' and c2['content'].endswith('（改）') and c2['employee_name'] == '测试员工2', c2)
st, lst = call('GET', '/api/complaints?q=' + urllib.parse.quote('服务态度'))
check('filter complaints by q', any(x['id'] == cid for x in lst), lst)
st, lst = call('GET', f'/api/complaints?employee_id={eid}&start=2026-12-18&end=2026-12-18')
check('filter complaints by employee/date', any(x['id'] == cid for x in lst), lst)
st, lst = call('GET', '/api/complaints?start=2026-12-19')
check('complaint date filter excludes others', all(x['id'] != cid for x in lst), lst)
st, r = call('POST', '/api/complaints', {'customer_name': 'x', 'content': '  '})
check('empty complaint content rejected', st == 400, r)
st, r = call('POST', '/api/complaints', {'customer_name': 'x', 'content': 'y', 'employee_id': 999999})
check('invalid complaint employee rejected', st == 400, r)
st, r = call('POST', '/api/complaints', {'content': '未指定员工和客户的投诉', 'happened_at': '2026-12-18'})
check('complaint without employee/customer allowed', st == 200 and r['employee_id'] is None and r['customer_name'] == '', r)
call('DELETE', f"/api/complaints/{r['id']}")
st, r = call('DELETE', f'/api/complaints/{cid}')
check('delete complaint', st == 200)

# 6. export csv
for t in ['attendance', 'leaves', 'complaints']:
    st, ct, body = call('GET', f'/api/export/csv?type={t}', raw=True)
    check(f'csv export {t}', st == 200 and 'text/csv' in ct and body.startswith('\ufeff'.encode('utf-8')), (st, ct))

# 7. dashboard consistency
st, dash = call('GET', '/api/dashboard?range=month')
check('dashboard kpi present', st == 200 and 'attendanceRate' in dash['kpi'], dash)
k = dash['kpi']
st, det = call('GET', f"/api/attendance?start={dash['range']['start']}&end={dash['range']['end']}")
det_present = sum(1 for r in det if r['status'] in ('出勤', '迟到'))
det_leave_att = sum(1 for r in det if r['status'] in ('请假', '休班'))
det_late = sum(1 for r in det if r['status'] == '迟到')
exp_rate = round(det_present / len(det) * 100, 1) if len(det) > 0 else 0
check('kpi matches attendance details', k['presentDays'] == det_present and k['lateCount'] == det_late and k['totalRecords'] == len(det) and abs(k['attendanceRate'] - exp_rate) < 0.11, (k, det_present, det_late, len(det), exp_rate))
st, lvs = call('GET', f"/api/leaves?start={dash['range']['start']}&end={dash['range']['end']}")
check('leaveDays kpi = sum(leave_records.days)', abs(k['leaveDays'] - sum(x['days'] for x in lvs)) < 0.01, (k['leaveDays'], lvs))
check('leaveDays kpi = pie total', abs(k['leaveDays'] - sum(x['value'] for x in dash['leaveTypes'])) < 0.01, (k['leaveDays'], dash['leaveTypes']))

# 员工维度统计
emps = dash['employeeStats']
need_keys = ('employee_id', 'name', 'presentDays', 'lateCount', 'leaveDays', 'complaintCount', 'attendanceRate')
check('employeeStats rows & fields', len(emps) >= 10 and all(kk in emps[0] for kk in need_keys), emps[:1])
st, range_complaints = call('GET', f"/api/complaints?start={dash['range']['start']}&end={dash['range']['end']}")
assigned_complaints = sum(1 for c in range_complaints if c['employee_id'])
check('employeeStats sums match kpi', sum(e['presentDays'] for e in emps) == k['presentDays'] and sum(e['lateCount'] for e in emps) == k['lateCount'] and abs(sum(e['leaveDays'] for e in emps) - k['leaveDays']) < 0.01 and sum(e['complaintCount'] for e in emps) == assigned_complaints, (k, [(e['name'], e['presentDays'], e['lateCount'], e['leaveDays'], e['complaintCount']) for e in emps]))
st, dash_g = call('GET', '/api/dashboard?range=month&group=' + urllib.parse.quote('技术部'))
check('group filter removed', st == 200 and len(dash_g['employeeStats']) == len(emps) and all('group_label' not in e for e in dash_g['employeeStats']), dash_g['employeeStats'][:1])
zero_emp = next((e for e in emps if e['totalRecords'] == 0), None)
if zero_emp is not None:
    check('employeeStats rate null when no records', zero_emp['attendanceRate'] is None, zero_emp)
st, dash2 = call('GET', '/api/dashboard?range=month')
check('groupRates removed', st == 200 and 'groupRates' not in dash2, list(dash2.keys()))

# 8. backup -> mutate -> restore
st, bk = call('GET', '/api/backup')
check('backup shape', st == 200 and len(bk['employees']) >= 10 and len(bk['attendance']) > 0)
before_counts = (len(bk['employees']), len(bk['attendance']), len(bk['leave_records']), len(bk['complaints']))
st, r = call('POST', '/api/restore', {'data': bk})
check('restore roundtrip', st == 200 and (r['counts']['employees'], r['counts']['attendance'], r['counts']['leaves'], r['counts']['complaints']) == before_counts, r)
st, r = call('POST', '/api/restore', {'data': {'foo': 1}})
check('restore invalid rejected', st == 400, r)

# 9. QA 修复项回归
st, r = call('POST', '/api/attendance', {'employee_id': eid, 'date': 'not-a-date', 'status': '出勤'})
check('invalid date rejected', st == 400, r)
st, r = call('POST', '/api/attendance/batch', {'employee_ids': [eid], 'start_date': '2026-12-01', 'end_date': 'bad', 'status': '出勤'})
check('batch invalid end_date rejected', st == 400, r)
st, r = call('POST', '/api/attendance/batch', {'employee_ids': [999999], 'start_date': '2026-12-01', 'end_date': '2026-12-02', 'status': '出勤'})
check('batch nonexistent employee rejected', st == 400, r)
st, r = call('DELETE', '/api/attendance/999999')
check('delete missing attendance 404', st == 404, r)
st, r = call('DELETE', '/api/complaints/999999')
check('delete missing complaint 404', st == 404, r)
st, r = call('POST', '/api/complaints', {'content': 'x', 'happened_at': 'bad'})
check('complaint invalid date rejected', st == 400, r)

# leave_id 精确清理：A 与 B 相邻不重叠，删 A 不影响 B
st, A = call('POST', '/api/leaves', {'employee_id': eid, 'type': '休班', 'start_date': '2026-12-14', 'end_date': '2026-12-15', 'sync': True})
st, B = call('POST', '/api/leaves', {'employee_id': eid, 'type': '事假', 'start_date': '2026-12-16', 'end_date': '2026-12-16', 'sync': True})
st, r = call('DELETE', f"/api/leaves/{A['id']}")
st, rowsA = call('GET', f'/api/attendance?employee_id={eid}&start=2026-12-14&end=2026-12-15')
st, rowsB = call('GET', f'/api/attendance?employee_id={eid}&start=2026-12-16&end=2026-12-16')
check('delete A clears A attendance', len(rowsA) == 0, rowsA)
check('delete A keeps B attendance', len(rowsB) == 1 and rowsB[0]['status'] == '请假', rowsB)

# 编辑休班缩短区间：旧日期自动考勤被清理
st, lv3 = call('POST', '/api/leaves', {'employee_id': eid, 'type': '年假', 'start_date': '2026-12-08', 'end_date': '2026-12-10', 'sync': True})
st, lv4 = call('PUT', f"/api/leaves/{lv3['id']}", {'start_date': '2026-12-08', 'end_date': '2026-12-08', 'days': 1, 'sync': True})
st, rowsOld = call('GET', f'/api/attendance?employee_id={eid}&start=2026-12-09&end=2026-12-10')
st, rowsNew = call('GET', f'/api/attendance?employee_id={eid}&start=2026-12-08&end=2026-12-08')
check('edit leave shrinks clears old auto attendance', len(rowsOld) == 0 and len(rowsNew) == 1, (rowsOld, rowsNew))

# CSV 公式注入转义
st, c2 = call('POST', '/api/complaints', {'customer_name': '=1+1', 'content': '@cmd', 'happened_at': '2026-12-18'})
st, ct, body = call('GET', '/api/export/csv?type=complaints&q=' + urllib.parse.quote('=1+1'), raw=True)
check('csv formula injection escaped', st == 200 and "'=1+1" in body.decode('utf-8'), body[:200])
call('DELETE', f"/api/complaints/{c2['id']}")
call('DELETE', f"/api/leaves/{B['id']}")
call('DELETE', f"/api/leaves/{lv3['id']}")

# cleanup: delete test employee then reseed for clean demo
st, r = call('DELETE', f'/api/employees/{eid}')
check('delete employee cascade', st == 200)

print(f'\nRESULT ok={ok} fail={fail}')
sys.exit(1 if fail else 0)
