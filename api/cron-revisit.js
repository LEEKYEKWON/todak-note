// Vercel Serverless: 재방문일(내원일) D-1 카카오 알림톡 / LMS 자동 발송 스케줄러 (Vercel Cron 연동)
const https = require('https');
const crypto = require('crypto');

const SUPABASE_URL = process.env.SUPABASE_URL || 'https://fabzvobawvtsdprixmyf.supabase.co';
const SUPABASE_KEY = process.env.SUPABASE_ANON_KEY || 'sb_publishable_h8kmyQtu5Q25wDiIHv3ZiQ_oiOCAc8O';

const SOLAPI_API_KEY = process.env.SOLAPI_API_KEY || 'NCSK8Y3GEABTX0B0KKZJU8';
const SOLAPI_API_SECRET = process.env.SOLAPI_API_SECRET || 'ANWFHRCJW1UD3OTT9TBJTO2XEQ1N3GED';
const SENDER_PHONE = process.env.SENDER_PHONE || '01093442378';
const KAKAO_CHANNEL_ID = process.env.KAKAO_CHANNEL_ID || 'KA01PF261113043443940D6zsL0yN1b6';
// 🌟 카카오 검수 완료 후 발급된 신규 템플릿 ID (2026-11-30 승인 완료)
const KAKAO_REVISIT_TEMPLATE_ID = process.env.KAKAO_REVISIT_TEMPLATE_ID || 'KA01TP261129070122825R0ak2ByLfxW';

// 💳 포트원(PortOne) V2 + 토스페이먼츠 월 자동 갱신 결제 설정
const PORTONE_API_SECRET = process.env.PORTONE_API_SECRET || 'I0pSzITbHmNNqFfa0hu9IpXwsHHkpV192iOz6JY2nN8Hu5UcSFYN3h2zVWq9kRNpaHF7PQPy8b5utJWT';
const PORTONE_CHANNEL_KEY = process.env.PORTONE_CHANNEL_KEY || 'channel-key-5f566e0e-65bb-46d3-8427-c41cfc020c1c';
const TEST_ACCOUNT_EMAILS = ['toss-test@todak.com', 'hayabusak@hotmail.com', 'hayabusak@naver.com'];
const EARLYBIRD_CONFIG_ID = 'system_earlybird_config';
const BILLING_SCHEDULES_ID = 'system_billing_schedules';

function getSolapiAuthHeader() {
  const date = new Date().toISOString();
  const salt = crypto.randomBytes(16).toString('hex');
  const signature = crypto.createHmac('sha256', SOLAPI_API_SECRET)
    .update(date + salt)
    .digest('hex');
  return `HMAC-SHA256 apiKey=${SOLAPI_API_KEY}, date=${date}, salt=${salt}, signature=${signature}`;
}

async function supabaseQuery(endpoint, options = {}) {
  const url = `${SUPABASE_URL}/rest/v1/${endpoint}`;
  const headers = {
    'apikey': SUPABASE_KEY,
    'Authorization': `Bearer ${SUPABASE_KEY}`,
    'Content-Type': 'application/json',
    'Prefer': options.prefer || 'return=representation',
    ...(options.headers || {})
  };

  try {
    const res = await fetch(url, { ...options, headers });
    if (!res.ok) {
      const errText = await res.text();
      return { ok: false, status: res.status, error: errText };
    }
    const data = await res.json();
    return { ok: true, data };
  } catch (err) {
    return { ok: false, error: err.message };
  }
}

// 🌟 초경량 단축 URL 생성기 (is.gd / tinyurl 백업)
async function getShortUrl(longUrl) {
  try {
    const res = await new Promise((resolve, reject) => {
      const req = https.get(`https://is.gd/create.php?format=simple&url=${encodeURIComponent(longUrl)}`, (r) => {
        let body = '';
        r.on('data', chunk => body += chunk);
        r.on('end', () => {
          if (r.statusCode === 200 && body.startsWith('http')) resolve(body.trim());
          else reject(new Error('is.gd failed'));
        });
      });
      req.on('error', reject);
      req.setTimeout(2500, () => { req.destroy(); reject(new Error('timeout')); });
    });
    return res;
  } catch (e) { }

  try {
    const res = await new Promise((resolve, reject) => {
      const req = https.get(`https://tinyurl.com/api-create.php?url=${encodeURIComponent(longUrl)}`, (r) => {
        let body = '';
        r.on('data', chunk => body += chunk);
        r.on('end', () => {
          if (r.statusCode === 200 && body.startsWith('http')) resolve(body.trim());
          else reject(new Error('tinyurl failed'));
        });
      });
      req.on('error', reject);
      req.setTimeout(2500, () => { req.destroy(); reject(new Error('timeout')); });
    });
    return res;
  } catch (e) { }

  return longUrl;
}

// KST(한국 표준시) 날짜 문자열 YYYY-MM-DD 생성
function getKSTDateString(daysOffset = 0) {
  const kstOffset = 9 * 60 * 60 * 1000;
  const target = new Date(Date.now() + kstOffset + daysOffset * 24 * 60 * 60 * 1000);
  const yyyy = target.getUTCFullYear();
  const mm = String(target.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(target.getUTCDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

// 문자열에서 YYYY-MM-DD 추출 헬퍼 (다양한 날짜 표기 호환)
function extractYMD(str) {
  if (!str) return null;
  const m = String(str).match(/(\d{4})[^\d]+(\d{1,2})[^\d]+(\d{1,2})/);
  if (!m) return null;
  const yyyy = m[1];
  const mm = String(m[2]).padStart(2, '0');
  const dd = String(m[3]).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

// 솔라피 메시지 단건/배치 전송
async function sendSolapiMessage(payloadObj) {
  return new Promise((resolve, reject) => {
    const payload = JSON.stringify(payloadObj);
    const options = {
      hostname: 'api.solapi.com',
      port: 443,
      path: '/messages/v4/send-many/detail',
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': getSolapiAuthHeader(),
        'Content-Length': Buffer.byteLength(payload)
      }
    };

    const req = https.request(options, res => {
      let data = '';
      res.on('data', chunk => data += chunk);
      res.on('end', () => {
        try {
          const parsed = JSON.parse(data);
          if (res.statusCode >= 400 || parsed.errorCode) {
            resolve({ ok: false, status: res.statusCode, error: parsed.errorMessage || parsed.message || 'Solapi error', raw: parsed });
          } else {
            resolve({ ok: true, data: parsed });
          }
        } catch (e) {
          resolve({ ok: res.statusCode < 400, raw: data });
        }
      });
    });

    req.on('error', err => resolve({ ok: false, error: err.message }));
    req.write(payload);
    req.end();
  });
}

function addOneMonthKST(baseYmd, preferredDay) {
  const [yStr, mStr, dStr] = String(baseYmd).split('-');
  let nextYear = parseInt(yStr, 10);
  let nextMonth = parseInt(mStr, 10) + 1;
  if (nextMonth > 12) {
    nextYear += 1;
    nextMonth = 1;
  }
  const targetDay = Number(preferredDay) > 0 ? Number(preferredDay) : parseInt(dStr, 10);
  const lastDayOfNextMonth = new Date(Date.UTC(nextYear, nextMonth, 0)).getUTCDate();
  const finalDay = Math.min(targetDay, lastDayOfNextMonth);
  return `${nextYear}-${String(nextMonth).padStart(2, '0')}-${String(finalDay).padStart(2, '0')}`;
}

function chargePortOneBillingKey({ billingKey, orderName, amount, customerEmail, customerName, customerPhone }) {
  return new Promise(resolve => {
    const payAmount = Number(amount) || 89000;
    const paymentId = `todak-auto-${Date.now()}-${Math.floor(Math.random() * 1000)}`;
    const safeCustomerKey = ('todak_billing_customer_' + (customerEmail || 'guest').trim().toLowerCase().replace(/[^a-zA-Z0-9\-_=.@]/g, '')).slice(0, 200);

    const postData = JSON.stringify({
      channelKey: PORTONE_CHANNEL_KEY,
      orderName: orderName || '토닥토닥노트 월 정기구독 자동결제',
      billingKey,
      amount: { total: payAmount },
      currency: 'KRW',
      customer: {
        id: safeCustomerKey,
        name: { full: customerName || '원장' },
        email: customerEmail || 'doctor@hospital.com',
        phoneNumber: customerPhone || '010-0000-0000'
      }
    });

    const options = {
      hostname: 'api.portone.io',
      port: 443,
      path: `/payments/${encodeURIComponent(paymentId)}/billing-key`,
      method: 'POST',
      headers: {
        'Authorization': `PortOne ${PORTONE_API_SECRET}`,
        'Content-Type': 'application/json',
        'Content-Length': Buffer.byteLength(postData)
      }
    };

    const portoneReq = https.request(options, portoneRes => {
      let data = '';
      portoneRes.on('data', chunk => { data += chunk; });
      portoneRes.on('end', () => {
        try {
          const parsed = JSON.parse(data);
          if (portoneRes.statusCode >= 400 || parsed.code) {
            resolve({ ok: false, paymentId, error: parsed.message || '결제 승인 실패', details: parsed });
            return;
          }
          resolve({ ok: true, paymentId, result: parsed });
        } catch (e) {
          resolve({ ok: portoneRes.statusCode < 400, paymentId, raw: data });
        }
      });
    });

    portoneReq.on('error', err => resolve({ ok: false, paymentId, error: err.message }));
    portoneReq.write(postData);
    portoneReq.end();
  });
}

async function runMonthlyAutoBilling({ dryRun = false } = {}) {
  const todayKST = getKSTDateString(0);
  const [schedRes, ebRes, usersRes] = await Promise.all([
    supabaseQuery(`reports?id=eq.${BILLING_SCHEDULES_ID}&select=raw_data`),
    supabaseQuery(`reports?id=eq.${EARLYBIRD_CONFIG_ID}&select=raw_data`),
    supabaseQuery('users?select=*')
  ]);

  const schedules = (schedRes.ok && Array.isArray(schedRes.data) && schedRes.data[0]?.raw_data)
    ? { ...schedRes.data[0].raw_data }
    : {};
  const ebConfig = (ebRes.ok && Array.isArray(ebRes.data) && ebRes.data[0]?.raw_data)
    ? ebRes.data[0].raw_data
    : { earlyBirdActive: true, closedAt: null };
  const users = (usersRes.ok && Array.isArray(usersRes.data)) ? usersRes.data : [];

  let dueCount = 0;
  let chargedCount = 0;
  let failedCount = 0;
  let schedulesChanged = false;
  const details = [];

  for (const user of users) {
    if (!user.billing_key) continue;

    const cleanEmail = (user.email || '').trim().toLowerCase();
    if (!cleanEmail) continue;

    if (TEST_ACCOUNT_EMAILS.includes(cleanEmail)) {
      details.push({ email: cleanEmail, hospitalName: user.hospital_name, status: 'SKIPPED_TEST_ACCOUNT' });
      continue;
    }

    const sched = schedules[cleanEmail];
    if (!sched || !sched.nextBillingDate) continue;
    if (sched.lastBilledDate === todayKST) continue;
    if (sched.nextBillingDate > todayKST) continue;

    // 전환 예약 플랜(pending_plan) 도래 여부 확인
    let effectivePlan = user.plan || 'Pro';
    let appliedPendingPlan = false;
    if (user.pending_plan) {
      const pendingYmd = extractYMD(user.pending_date);
      if (!pendingYmd || pendingYmd <= todayKST || sched.nextBillingDate <= todayKST) {
        effectivePlan = user.pending_plan;
        appliedPendingPlan = true;
      }
    }

    const isEarlyBird = (ebConfig.earlyBirdActive !== false) ||
      Boolean(ebConfig.closedAt && user.created_at && new Date(user.created_at) < new Date(ebConfig.closedAt));
    const isPro = effectivePlan.toLowerCase() === 'pro';
    const basePrice = isEarlyBird ? (isPro ? 139000 : 89000) : (isPro ? 199000 : 149000);

    let rooms = [];
    if (Array.isArray(user.clinic_rooms)) rooms = user.clinic_rooms;
    else if (typeof user.clinic_rooms === 'string') {
      try { rooms = JSON.parse(user.clinic_rooms); } catch (e) { }
    }
    const extraSlotCount = Math.max(0, rooms.length - 1);
    const slotUnitPrice = isPro ? 99000 : 74000;
    const totalAmount = basePrice + extraSlotCount * slotUnitPrice;

    dueCount += 1;

    if (dryRun) {
      details.push({
        email: cleanEmail,
        hospitalName: user.hospital_name,
        plan: effectivePlan,
        amount: totalAmount,
        nextBillingDate: sched.nextBillingDate,
        status: 'DRY_RUN_DUE'
      });
      continue;
    }

    const planTitle = isPro ? '고급형(Pro) 월 구독료' : '기본형(Standard) 월 구독료';
    const payRes = await chargePortOneBillingKey({
      billingKey: user.billing_key,
      orderName: `토닥토닥노트 ${planTitle} (자동갱신)`,
      amount: totalAmount,
      customerEmail: user.email,
      customerName: user.doctor_name,
      customerPhone: user.phone
    });

    if (payRes.ok) {
      chargedCount += 1;
      schedulesChanged = true;

      if (appliedPendingPlan) {
        try {
          await supabaseQuery(`users?email=eq.${encodeURIComponent(user.email)}`, {
            method: 'PATCH',
            body: JSON.stringify({
              plan: effectivePlan,
              pending_plan: null,
              pending_date: null
            })
          });
        } catch (e) { }
      }

      const nextDate = addOneMonthKST(todayKST, sched.billingDay || Number(todayKST.slice(8, 10)));
      schedules[cleanEmail] = {
        ...sched,
        lastBilledDate: todayKST,
        nextBillingDate: nextDate,
        lastPaymentId: payRes.paymentId,
        lastAmount: totalAmount,
        lastError: null,
        updatedAt: new Date().toISOString()
      };

      details.push({
        email: cleanEmail,
        hospitalName: user.hospital_name,
        plan: effectivePlan,
        amount: totalAmount,
        paymentId: payRes.paymentId,
        nextBillingDate: nextDate,
        status: 'CHARGED'
      });
    } else {
      failedCount += 1;
      schedulesChanged = true;
      schedules[cleanEmail] = {
        ...sched,
        lastError: payRes.error || '결제 승인 실패',
        updatedAt: new Date().toISOString()
      };

      details.push({
        email: cleanEmail,
        hospitalName: user.hospital_name,
        plan: effectivePlan,
        amount: totalAmount,
        error: payRes.error,
        status: 'FAILED'
      });
    }
  }

  if (schedulesChanged && !dryRun) {
    await supabaseQuery('reports', {
      method: 'POST',
      prefer: 'resolution=merge-duplicates,return=representation',
      body: JSON.stringify({
        id: BILLING_SCHEDULES_ID,
        hospital_name: '__SYSTEM__',
        patient_name: '__SYSTEM_BILLING_SCHEDULES__',
        next_visit_date: '',
        raw_data: schedules,
        created_at: new Date().toISOString()
      })
    });
  }

  return {
    todayKST,
    checkedUsers: users.length,
    dueCount,
    chargedCount,
    failedCount,
    details
  };
}

module.exports = async (req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');

  if (req.method === 'OPTIONS') {
    res.status(204).end();
    return;
  }

  try {
    const isTest = req.query.test === 'true' || req.body?.test === true;
    const dryRun = req.query.dryRun === 'true' || req.body?.dryRun === true;
    const targetDateParam = req.query.targetDate || req.body?.targetDate;
    const patientIdParam = req.query.patientId || req.body?.patientId;

    // 발송 대상 내원일 계산 (기본값: 내일 = D-1)
    const tomorrowKST = getKSTDateString(1);
    const targetYMD = targetDateParam ? extractYMD(targetDateParam) : tomorrowKST;

    console.log(`[Cron-Revisit] Target Date: ${targetYMD} (Tomorrow: ${tomorrowKST}, isTest: ${isTest})`);

    let revisitSummary = null;
    try {
      // 1. Supabase reports 테이블에서 리포트 목록 조회
      let query = 'reports?select=*&order=created_at.desc&limit=200';
      if (patientIdParam) {
        query = `reports?id=eq.${encodeURIComponent(patientIdParam)}&select=*`;
      }

      const dbRes = await supabaseQuery(query);
      if (!dbRes.ok || !Array.isArray(dbRes.data)) {
        revisitSummary = { success: false, error: 'DB 조회 실패', details: dbRes };
      } else {
        const allReports = dbRes.data;
        const targetList = [];

        for (const r of allReports) {
          const rid = String(r.id || '');
          if (rid.startsWith('system_') || rid.startsWith('demo_')) continue;
          const nextDateStr = r.next_visit_date || (r.raw_data && r.raw_data.nextVisitDate) || '';
          const parsedYMD = extractYMD(nextDateStr);

          // 대상 날짜 일치 여부 확인 (또는 테스트 모드에서 환자 ID 직접 지정 시)
          const isTargetDate = (parsedYMD === targetYMD);
          const isDirectMatch = Boolean(patientIdParam && String(r.id) === String(patientIdParam));

          if (isTargetDate || isDirectMatch) {
            targetList.push(r);
          }
        }

        if (targetList.length === 0) {
          revisitSummary = {
            success: true,
            message: `내원 예정일(${targetYMD})에 해당하는 환자가 없습니다.`,
            targetDate: targetYMD,
            totalChecked: allReports.length,
            sentCount: 0
          };
        } else {
          const host = req.headers.host || 'todak-note.vercel.app';
          const protocol = req.headers['x-forwarded-proto'] || 'https';

          const results = [];
          const messagesToSend = [];
          const processedReportIds = [];

          for (const r of targetList) {
            const raw = r.raw_data || {};
            const recipientPhone = (raw.phone || raw.receiverPhone || '').replace(/[^0-9]/g, '');

            if (!recipientPhone || recipientPhone.length < 10) {
              results.push({ id: r.id, patientName: r.patient_name, status: 'SKIPPED_NO_PHONE' });
              continue;
            }

            // 오늘 이미 해당 리포트에 대해 재방문 알림이 나갔는지 체크 (중복 발송 방지, 테스트 모드일 땐 강제 발송)
            const todayKST = getKSTDateString(0);
            if (!isTest && raw.revisitSentDate === todayKST) {
              results.push({ id: r.id, patientName: r.patient_name, status: 'SKIPPED_ALREADY_SENT_TODAY' });
              continue;
            }

            const hospName = (r.hospital_name || raw.hospitalName || '토닥토닥 안심진료').replace(/^[🏥🏢🏛️\s]+/, '').trim();
            let patientName = (r.patient_name || raw.patientName || '환자').trim();
            patientName = patientName.replace(/^([^(\n]+?)\s*님(?=\s*\(|$)/, '$1').trim();
            patientName = patientName.replace(/\s*\([^)]*\)/g, '').trim(); // (만 72세) 등 나이/괄호 제거하여 순수 이름만 추출
            const doctorName = (raw.doctorName || '담당 원장').replace(/원장\s*$/, '').trim();
            const roomName = raw.roomName || '1진료실';
            const visitDateText = r.next_visit_date || raw.nextVisitDate || targetYMD;
            const visitNotice = r.next_visit_notice || raw.nextVisitNotice || '처방약 복용 후 경과 확인 및 추적 진료';
            const hospPhone = raw.hospitalPhone || SENDER_PHONE || '010-9344-2378';

            // 리포트 확인 링크
            const reportUrl = `${protocol}://${host}/report.html?id=${r.id}`;
            let shortUrl = reportUrl;
            try {
              shortUrl = await getShortUrl(reportUrl);
            } catch (e) { }

            // 🌟 카카오 알림톡 템플릿 변수 (솔라피 승인 규격과 100% 일치 - 7개 항목)
            const kakaoVariables = {
              '#{병원명}': hospName,
              '#{환자명}': patientName,
              '#{원장명}': doctorName,
              '#{예약일시}': visitDateText,
              '#{진료실}': roomName,
              '#{안내메모}': visitNotice,
              '#{병원전화번호}': hospPhone
            };

            // 🌟 카카오 알림톡 본문 (치환 규격)
            const ataText = `[${hospName}]
${patientName} 님, 내일 병원 내원 일정 안내드립니다.

${doctorName} 원장님과의 진료 예약 일정이 내일로 예정되어 있습니다.
잊지 마시고 편안한 마음으로 내원해 주세요.

■ 예약 일시: ${visitDateText}
■ 담당 진료실: ${roomName} (${doctorName} 원장)
■ 안내 메모: ${visitNotice}

바쁘신 일정으로 방문이 어려우시거나 일정 변경이 필요하신 경우, 병원(${hospPhone})으로 미리 연락 주시면 변경을 도와드리겠습니다.

환자분의 빠른 쾌유를 진심으로 응원합니다.`;

            // 대체 문자 (LMS) 본문 (리포트 링크 포함)
            const lmsText = `[${hospName}]
${patientName} 님, 내일 병원 내원 일정 안내드립니다.

${doctorName} 원장님과의 진료 예약 일정이 내일로 예정되어 있습니다.
잊지 마시고 편안한 마음으로 내원해 주세요.

■ 예약 일시: ${visitDateText}
■ 담당 진료실: ${roomName} (${doctorName} 원장)
■ 안내 메모: ${visitNotice}

바쁘신 일정으로 방문이 어려우시거나 일정 변경이 필요하신 경우, 병원(${hospPhone})으로 미리 연락 주시면 변경을 도와드리겠습니다.

환자분의 빠른 쾌유를 진심으로 응원합니다.

👉 지난 안심 진료노트 다시보기:
${shortUrl}`;

            // 카카오 템플릿 ID 존재 여부에 따라 ATA(알림톡) 또는 LMS(장문 문자) 분기
            let msgObj;
            if (KAKAO_REVISIT_TEMPLATE_ID) {
              msgObj = {
                to: recipientPhone,
                from: SENDER_PHONE,
                type: 'ATA',
                text: ataText,
                kakaoOptions: {
                  pfId: KAKAO_CHANNEL_ID,
                  templateId: KAKAO_REVISIT_TEMPLATE_ID,
                  variables: kakaoVariables,
                  disableSms: false // 카톡 실패 시 문자 대체 발송
                }
              };
            } else {
              // 🌟 템플릿 심사 대기 중에는 LMS(장문 문자)로 100% 즉시 확실하게 전달!
              msgObj = {
                to: recipientPhone,
                from: SENDER_PHONE,
                type: 'LMS',
                subject: `[${hospName}] 내일 병원 내원 일정 안내`,
                text: lmsText
              };
            }

            messagesToSend.push(msgObj);
            processedReportIds.push({ id: r.id, raw });
            results.push({
              id: r.id,
              patientName,
              phone: recipientPhone,
              visitDate: visitDateText,
              type: msgObj.type,
              status: dryRun ? 'DRY_RUN' : 'QUEUED'
            });
          }

          if (dryRun || messagesToSend.length === 0) {
            revisitSummary = {
              success: true,
              dryRun: Boolean(dryRun),
              targetDate: targetYMD,
              count: messagesToSend.length,
              results
            };
          } else {
            // 2. 솔라피 발송 실행 (allowDuplicates: true 로 동일 보호자 번호 가족/형제 동반 예약도 100% 모두 발송!)
            const sendResult = await sendSolapiMessage({
              allowDuplicates: true,
              messages: messagesToSend
            });

            // 3. 발송 완료 플래그 Supabase DB 갱신
            if (sendResult.ok && !isTest) {
              const todayKST = getKSTDateString(0);
              for (const item of processedReportIds) {
                try {
                  const updatedRaw = { ...item.raw, revisitSentDate: todayKST, revisitSentAt: new Date().toISOString() };
                  await supabaseQuery(`reports?id=eq.${encodeURIComponent(item.id)}`, {
                    method: 'PATCH',
                    body: JSON.stringify({ raw_data: updatedRaw })
                  });
                } catch (e) { }
              }
            }

            revisitSummary = {
              success: sendResult.ok,
              sendType: KAKAO_REVISIT_TEMPLATE_ID ? 'ATA(카카오 알림톡)' : 'LMS(장문 문자 - 템플릿 승인 전 임시 발송)',
              targetDate: targetYMD,
              sentCount: messagesToSend.length,
              solapiResponse: sendResult,
              details: results
            };
          }
        }
      }
    } catch (revisitErr) {
      console.error('[Cron-Revisit Revisit Phase Error]', revisitErr);
      revisitSummary = { success: false, error: revisitErr.message };
    }

    // 💳 2단계: 매월 정기구독 자동 갱신 결제 실행 (특정 환자 테스트 호출이 아닐 때만 실행)
    let billingSummary = null;
    if (!patientIdParam) {
      try {
        billingSummary = await runMonthlyAutoBilling({ dryRun });
      } catch (billErr) {
        console.error('[Cron-Revisit Billing Phase Error]', billErr);
        billingSummary = { error: billErr.message };
      }
    }

    res.status(200).json({
      ...(revisitSummary || { success: true }),
      billing: billingSummary
    });

  } catch (err) {
    console.error('[Cron-Revisit Error]', err);
    res.status(500).json({ error: err.message });
  }
};
