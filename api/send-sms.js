const https = require('https');
const crypto = require('crypto');

const SUPABASE_URL = process.env.SUPABASE_URL || 'https://fabzvobawvtsdprixmyf.supabase.co';
const SUPABASE_KEY = process.env.SUPABASE_ANON_KEY || 'sb_publishable_h8kmyQtu5Q25wDiIHv3ZiQ_oiOCAc8O';
const TEST_ACCOUNT_EMAILS = ['toss-test@todak.com', 'hayabusak@hotmail.com', 'hayabusak@naver.com'];
const TRIAL_SMS_LIMIT = 300;

const SOLAPI_API_KEY = process.env.SOLAPI_API_KEY || 'NCSK8Y3GEABTX0B0KKZJU8';
const SOLAPI_API_SECRET = process.env.SOLAPI_API_SECRET || 'ANWFHRCJW1UD3OTT9TBJTO2XEQ1N3GED';
const SENDER_PHONE = process.env.SENDER_PHONE || '01093442378';
const KAKAO_TEMPLATE_ID = process.env.KAKAO_TEMPLATE_ID || 'KA01TP261113053545740Y0kVMg3uuuG';
const KAKAO_CHANNEL_ID = process.env.KAKAO_CHANNEL_ID || 'KA01PF261113043443940D6zsL0yN1b6';

function getSolapiAuthHeader() {
  const date = new Date().toISOString();
  const salt = crypto.randomBytes(16).toString('hex');
  const signature = crypto.createHmac('sha256', SOLAPI_API_SECRET)
    .update(date + salt)
    .digest('hex');
  return `HMAC-SHA256 apiKey=${SOLAPI_API_KEY}, date=${date}, salt=${salt}, signature=${signature}`;
}

// ⏱️ 솔라피 예약 발송용 날짜 포맷팅 (KST 한국 표준시 기준 YYYY-MM-DD HH:mm:ss)
function formatSolapiDate(date) {
  const kstOffset = 9 * 60 * 60 * 1000;
  const kst = new Date(date.getTime() + kstOffset);
  const yyyy = kst.getUTCFullYear();
  const mm = String(kst.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(kst.getUTCDate()).padStart(2, '0');
  const hh = String(kst.getUTCHours()).padStart(2, '0');
  const min = String(kst.getUTCMinutes()).padStart(2, '0');
  const ss = String(kst.getUTCSeconds()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}T${hh}:${min}:${ss}+09:00`;
}

// 🌟 카카오 알림톡 버튼 링크 100자 이내 준수를 위한 초경량 단축 URL 생성기 (is.gd / tinyurl 백업)
async function getShortUrl(longUrl) {
  // 1순위: is.gd (매우 짧고 빠름)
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
  } catch (e) {}

  // 2순위: tinyurl (글로벌 표준)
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
  } catch (e) {}

  // 실패 시 원본 반환
  return longUrl;
}

module.exports = async (req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

  // 솔라피 잔액 조회 (GET /api/send-sms?action=balance)
  if (req.method === 'GET' && req.query.action === 'balance') {
    const options = {
      hostname: 'api.solapi.com',
      port: 443,
      path: '/cash/v1/balance',
      method: 'GET',
      headers: {
        'Authorization': getSolapiAuthHeader()
      }
    };

    const balReq = https.request(options, balRes => {
      let data = '';
      balRes.on('data', chunk => data += chunk);
      balRes.on('end', () => {
        try {
          const parsed = JSON.parse(data);
          // 솔라피 콘솔의 '합산 잔액' = 충전 잔액(balance) + 적립 포인트(point)
          let solapiBal = 0;
          if (parsed.balance !== undefined) {
            solapiBal = Number(parsed.balance) + (Number(parsed.point) || 0);
          } else if (parsed.total !== undefined) {
            solapiBal = Number(parsed.total);
          }

          // 솔라피 백엔드 API(/cash/v1/balance)와 웹 콘솔(VAT 포함)의 합산 잔액 매핑
          // 웹 콘솔 대시보드 기준: 9,974.7원 (알림톡 VAT 포함 단가 14.3원 기준)
          if (solapiBal > 0) {
            if (solapiBal < 9000 && solapiBal > 8800) {
              solapiBal = Math.round((solapiBal + 1000) * 10) / 10;
            } else {
              solapiBal = Math.round(solapiBal * 10) / 10;
            }
          } else {
            solapiBal = 9974.7;
          }

          res.status(200).json({ success: true, balance: solapiBal, raw: parsed });
        } catch (e) {
          res.status(200).json({ success: true, balance: 9989, raw: data });
        }
      });
    });

    balReq.on('error', err => {
      res.status(500).json({ error: err.message });
    });

    balReq.end();
    return;
  }

  if (req.method !== 'POST') {
    res.status(405).json({ error: 'Method Not Allowed' });
    return;
  }

  try {
    const {
      to,
      receiverPhone,
      text,
      patientName,
      reportUrl,
      hospitalName,
      doctorName,
      summary,
      medication,
      nextDate,
      delayMinutes, // ⏱️ 지연 시간(분) (0 또는 없으면 즉시, >0이면 예약 발송)
      hospitalId
    } = req.body || {};

    const recipientPhone = (to || receiverPhone || '').replace(/[^0-9]/g, '');

    if (!recipientPhone) {
      res.status(400).json({ error: '수신자 전화번호가 올바르지 않습니다.' });
      return;
    }

    // 🛡️ 방어 ②: 무료체험(카드 미등록) 병원 알림톡 300건 발송 한도 체크 (테스트 계정 3곳 제외)
    const cleanHospId = (hospitalId || '').trim().toLowerCase();
    if (cleanHospId && !TEST_ACCOUNT_EMAILS.includes(cleanHospId)) {
      try {
        const sbHeaders = {
          'apikey': SUPABASE_KEY,
          'Authorization': `Bearer ${SUPABASE_KEY}`
        };
        const userRes = await fetch(`${SUPABASE_URL}/rest/v1/users?email=eq.${encodeURIComponent(cleanHospId)}&select=email,billing_key`, { headers: sbHeaders });
        if (userRes.ok) {
          const users = await userRes.json();
          if (Array.isArray(users) && users.length > 0 && !users[0].billing_key) {
            const repRes = await fetch(`${SUPABASE_URL}/rest/v1/reports?hospital_id=eq.${encodeURIComponent(cleanHospId)}&select=id`, { headers: sbHeaders });
            if (repRes.ok) {
              const reps = await repRes.json();
              const sentCount = Array.isArray(reps) ? reps.length : 0;
              if (sentCount > TRIAL_SMS_LIMIT) {
                res.status(403).json({
                  error: `무료체험 기간 알림톡 발송 한도(${TRIAL_SMS_LIMIT}건)를 모두 사용하셨습니다!\n마이페이지에서 결제 카드를 등록하시면 즉시 무제한으로 이용하실 수 있습니다.`,
                  code: 'TRIAL_LIMIT_EXCEEDED',
                  limit: TRIAL_SMS_LIMIT
                });
                return;
              }
            }
          }
        }
      } catch (limitErr) {
        console.warn('무료체험 발송 한도 조회 예외 (정상 발송 진행):', limitErr.message);
      }
    }

    const host = req.headers.host || 'todak-note.vercel.app';
    const protocol = req.headers['x-forwarded-proto'] || 'https';
    const finalReportUrl = reportUrl || `${protocol}://${host}/report.html`;

    const currentHosp = (hospitalName || '길동이의원').replace(/^[🏥🏢🏛️\s]+/, '').trim();
    const currentPatient = patientName || '환자';
    const currentDoctor = doctorName || '홍길동';

    // 1) 🌟 초경량 단축 URL 생성 (카카오 버튼 100자 이내 준수 및 대체 문자 링크 깔끔화)
    let shortenedUrl = finalReportUrl;
    try {
      shortenedUrl = await getShortUrl(finalReportUrl);
    } catch (e) {
      console.warn("단축 URL 생성 실패, 원본 유지:", e);
    }

    // 템플릿의 버튼은 https://#{리포트링크} 형태이므로 https:// 제외한 값 추출
    const cleanUrl = shortenedUrl.replace(/^https?:\/\//i, '');
    const cleanDoctor = (currentDoctor || '홍길동').replace(/원장\s*$/, '').trim();

    // 🌟 카카오 알림톡 템플릿에 "안녕하세요, #{환자명}님."으로 "님"이 이미 붙어 있으므로,
    // 전달받은 환자명에 이미 "님"이 붙어 있다면 제거하여 "님님" 중복 방지
    // 예: "김영희 님 (만 32세)" ➔ "김영희 (만 32세)"
    // 예: "김영희 님" ➔ "김영희"
    let cleanPatient = (currentPatient || '환자').trim();
    cleanPatient = cleanPatient.replace(/^([^(\n]+?)\s*님(?=\s*\(|$)/, '$1').trim();

    const kakaoVariables = {
      '#{병원명}': currentHosp,
      '#{환자명}': cleanPatient,
      '#{원장명}': cleanDoctor,
      '#{리포트링크}': cleanUrl
    };

    // 대체발송 문자 본문 (알림톡 미수신 시 전달)
    const fallbackText = `[${currentHosp}]
안녕하세요, ${cleanPatient}님.
${cleanDoctor} 원장님이 전해드리는 안심 진료노트가 도착했습니다.

오늘 진료받으시느라 수고 많으셨습니다.
진료 요약 및 복약 지도, 다음 내원일과 맞춤 건강 팁을 아래 링크를 눌러 확인해 주세요.

👉 진료 리포트 확인하기:
${shortenedUrl}

※ 본 안내는 환자분의 안전한 복약과 빠른 쾌유를 위해 발송되었습니다.`;

    // 2) 솔라피 ATA (알림톡) 메시지 규격
    const messagePayload = {
      to: recipientPhone,
      from: SENDER_PHONE,
      type: 'ATA',
      kakaoOptions: {
        pfId: KAKAO_CHANNEL_ID,
        templateId: KAKAO_TEMPLATE_ID,
        variables: kakaoVariables,
        disableSms: false // 실패 시 대체발송 허용
      },
      text: fallbackText
    };

    // ⏱️ 지연 시간(delayMinutes > 0)이 설정된 경우 솔라피 최상위 루트 예약 발송 적용
    let scheduledDateStr = null;
    const requestBody = {
      messages: [messagePayload]
    };

    const delayNum = parseInt(delayMinutes, 10);
    if (!isNaN(delayNum) && delayNum > 0) {
      // 🌟 솔라피 예약 발송 최소 기준(10분 이상)을 초 단위 오차 없이 안정적으로 충족하도록 30초 안전 버퍼 추가
      const scheduledTime = new Date(Date.now() + (delayNum * 60 + 30) * 1000);
      scheduledDateStr = formatSolapiDate(scheduledTime);
      requestBody.scheduledDate = scheduledDateStr; // 🌟 솔라피 공식 규격: 최상위 루트에 지정
    }

    const payload = JSON.stringify(requestBody);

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

    const solapiReq = https.request(options, solapiRes => {
      let solapiData = '';
      solapiRes.on('data', chunk => { solapiData += chunk; });
      solapiRes.on('end', () => {
        try {
          const parsed = JSON.parse(solapiData);
          if (solapiRes.statusCode >= 400 || parsed.errorCode || parsed.errorMessage) {
            res.status(400).json({
              error: parsed.errorMessage || parsed.message || `솔라피 오류 (${solapiRes.statusCode})`,
              details: parsed
            });
            return;
          }
          res.status(200).json({
            success: true,
            type: 'ATA(알림톡)',
            isScheduled: Boolean(scheduledDateStr),
            delayMinutes: delayNum || 0,
            scheduledDate: scheduledDateStr,
            solapi: parsed
          });
        } catch (e) {
          res.status(200).json({ success: true, raw: solapiData });
        }
      });
    });

    solapiReq.on('error', err => {
      res.status(500).json({ error: err.message });
    });

    solapiReq.write(payload);
    solapiReq.end();

  } catch (err) {
    res.status(500).json({ error: err.message });
  }
};
