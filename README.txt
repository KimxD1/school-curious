=============================================================
 🏫 초등학교가 궁금해요!
 만 5세 동생들이 초등학교 형님·누나에게 묻는 질문판
=============================================================

■ 내 컴퓨터에서 실행하기 (평소와 똑같아요)

  cd 【압축 푼 폴더 위치】\school-curious
  npm install
  npm start

  → 사이트        http://localhost:3000
  → 선생님 메뉴   http://localhost:3000/admin   (사이트 맨 아래 [🔒 선생님] 버튼으로도 들어가요)
  ※ 추가 설치 패키지가 없어서 npm install 이 금방 끝나요.


■ 폴더 구성

  school-curious
  ├─ server.js              서버 (★ 관리자 비밀번호가 여기 있어요)
  ├─ filter.js              나쁜 말 거르개 (고칠 필요 없음)
  ├─ package.json
  ├─ data
  │   ├─ questions.json     처음 질문 (이후에는 선생님 메뉴에서 고쳐요)
  │   └─ badwords.json      ★ 기본으로 막을 말 / 허용할 말
  └─ public
      ├─ index.html, style.css, app.js        아이들이 쓰는 화면
      ├─ admin.html, admin.css, admin.js      선생님 메뉴
      ├─ icons.svg          아이콘 모음 (Phosphor Icons)
      └─ videos
          └─ q1~q18.mp4     동생들이 직접 찍은 질문 영상 (1~18번)


■ 답하는 방법 2가지

  💬 키보드로 쓰기 : 글자판으로 짧게 한 줄 (나쁜 말은 자동으로 막혀요)
  ✍️ 손으로 쓰기 : 손가락으로 종이에 쓰듯 글씨·그림을 그려서 보내요 (1·2학년용)
                  색깔 6가지 / 굵기 3가지 / 지우개 / 되돌리기 / 다 지우기
  - 쓰기 전에 몇 학년인지 고르고 내 이름(실명, 한글 2~10글자)을 꼭 써야 해요.
    이름을 안 쓰면 답이 올라가지 않아요. 답 옆에 "3학년 김민준"처럼 이름이 보여요.


■ 선생님 메뉴 (비밀번호 9520)

  📋 올라온 답    : 모든 채팅·손글씨를 질문별로 보고 [🗑 지우기]
  🎓 학년별 분포  : 모든 답을 모아 학년별 답 수·비율(키보드/손글씨 나눠서)과 질문×학년 표로 보기
  ❓ 질문 관리    : 질문 내용·아이콘·카드 색 고치기, 영상 올리기·바꾸기·빼기
  👀 확인 기다림  : (설정을 켰을 때) 손글씨를 보고 [✅ 보이기] 를 눌러야 화면에 나와요
  🚫 막힌 글 기록 : 아이들이 보내려다 나쁜 말 때문에 막힌 채팅
  ⚙️ 설정
     - 손글씨는 선생님이 확인한 뒤에 보이기 (켜기/끄기)
       ※ 손글씨는 그림이라 나쁜 말 거르개가 읽지 못해요. 걱정되면 켜 두세요.
     - 막을 말 더하기 / 막히면 안 되는 말 더하기  (바로 적용, 다시 배포할 필요 없음)
     - 거르개 시험해 보기
     - 모든 답 지우기 (테스트한 답을 행사 전에 한 번에 지울 때)
  - 비밀번호를 5번 틀리면 1분 동안 잠겨요.
  - 10분 동안 아무것도 안 하면 자동으로 로그아웃돼요.

  비밀번호 바꾸기
   방법 1) server.js 위쪽의  const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || '【9520】';
   방법 2) Azure 포털 → 웹앱 → 설정 → 환경 변수 → 새로 추가
           이름: ADMIN_PASSWORD   값: 【새 비밀번호】
           (GitHub에 비밀번호가 보이지 않게 하려면 방법 2가 더 안전해요)


■ 질문 내용 바꾸기 / 영상 넣기  →  선생님 메뉴 [질문 관리] 탭

  1) 선생님 메뉴(/admin)에 들어가서 [질문 관리] 탭을 눌러요.
  2) 질문마다 카드가 있어요.
     - 질문 내용 : 글자를 고쳐요
     - 아이콘    : 그림 타일을 누르면 32가지 아이콘 중에서 골라요
     - 카드 색   : 동그라미 12가지 색 중에서 골라요
     → 다 고치면 [저장]  (아이들 화면에도 10초 안에 바뀌어요. 새로고침 필요 없음)
  3) 영상 : [영상 올리기] / [영상 바꾸기] 를 눌러 mp4 파일을 고르면 바로 올라가요.
            올리는 동안 진행 막대(%)가 보이고, 원래 영상은 자동으로 지워져요.
            [영상 빼기] 를 누르면 "영상 준비 중" 화면으로 돌아가요.

  영상 크기 안내
   - mp4 파일, 한 개에 100MB 이하를 추천해요. (최대 【500】MB → server.js 의 VIDEO_MAX_MB)
   - Azure 무료(F1) 요금제는 저장 공간이 1GB예요. 18개를 모두 넣으려면 한 개에 50MB 정도로 맞춰 주세요.
   - 휴대폰으로 찍은 영상이 너무 크면, 휴대폰 갤러리의 '편집 → 저장 화질 낮추기'나
     무료 프로그램(예: HandBrake)으로 줄일 수 있어요.

  질문·영상이 저장되는 곳
   - 내 컴퓨터 : data/questions.json, data/videos 폴더
   - Azure     : /home/data/school-curious  (GitHub로 다시 배포해도 지워지지 않아요)
   ※ data/questions.json 은 "처음 질문"이에요. Azure에 처음 올릴 때만 이 파일이 복사되고,
     그 다음부터는 선생님 메뉴에서 고친 내용이 기준이 돼요.


■ 나쁜 말 거르기

  - 욕설(시발·병신·개새끼·지랄·존나·미친 등)과 변형, 자음 욕(ㅅㅂ·ㅂㅅ…)은 기본으로 막혀요.
  - 띄어쓰기·숫자·기호 끼워 넣기(바1보, 바@보, 바 보), 자음모음 쪼개 쓰기(ㅂㅏㅂㅗ),
    영어 자판(qkqh)도 잡아요.
  - 막을 말은 선생님 메뉴 ⚙️ 설정에서 더하는 게 제일 쉬워요.
    (기본 목록은 data/badwords.json 에 있어요)
  - 막힌 채팅은 올라가지 않고 "고운 말로 다시 써 볼까요?" 안내가 크게 떠요.


■ 태블릿 + 스탠바이미2 미러링으로 쓸 때

  - 태블릿에서는 꼭 Azure 주소(https://…)로 접속하세요.
    (https 주소여야 '화면 꺼짐 방지'가 작동해요. 태블릿 화면 꺼짐 시간도 길게 해 두면 더 좋아요)
  - 오른쪽 위 [⛶ 전체 화면] 을 누르거나, 크롬 메뉴 → '홈 화면에 추가' 로 설치하면 주소창 없이 보여요.
  - 가로 화면에서 [손으로 쓰기]를 누르면 영상 칸이 접히고 쓰는 칸이 크게 나와요.
  - 2분 동안 아무도 만지지 않으면 처음 화면으로 돌아가고 학년·쓰던 글이 지워져요. (다음 친구 차례)
    시간을 바꾸려면 public/app.js 맨 위의  IDLE_SECONDS = 【120】  숫자를 바꾸세요. (초 단위)
  - 선생님 메뉴는 아이들이 쓰는 태블릿 말고 선생님 휴대폰·PC에서 여는 것을 추천해요.


■ 저장되는 곳 (채팅·손글씨·설정·막힌 글 기록)

  - 내 컴퓨터: data 폴더 (comments.json, settings.json, blocked.json, questions.json, drawings·videos 폴더)
  - Azure 웹앱: /home/data/school-curious
    → GitHub로 다시 올려도 지워지지 않아요.
  - 이 파일들은 GitHub에 올라가지 않도록 .gitignore 에 넣어 두었어요.


■ Azure 웹앱 만들기 (Cloud Shell)  ※ 【 】 부분만 프로젝트에 맞게 바꾸세요

  az group create --name 【rg-school-curious】 --location koreacentral

  az appservice plan create --name 【plan-school-curious】 --resource-group 【rg-school-curious】 --sku F1 --is-linux

  az webapp create --name 【school-curious】 --resource-group 【rg-school-curious】 --plan 【plan-school-curious】 --runtime "NODE:22-lts"

  ※ 웹앱 이름은 전 세계에서 하나뿐이어야 해요. 이미 있으면 다른 이름으로 바꾸세요.
  ※ 이미 만들어 둔 F1 요금제를 같이 쓰려면 두 번째 줄은 건너뛰고,
    세 번째 줄의 --resource-group / --plan 에 기존 이름을 넣으세요.
  ※ 만든 뒤에는 평소처럼 Azure 포털 → 배포 센터 → GitHub 연결.


■ 사용한 오픈소스

  - 아이콘: Phosphor Icons (Duotone)  https://phosphoricons.com
    MIT License · Copyright (c) 2023 Phosphor Icons
    → 무료로 쓰고 고칠 수 있어요. public/icons.svg 맨 위에 저작권 표시가 들어 있으니 지우지 말아 주세요.
  - 글꼴: Pretendard (SIL Open Font License), Jua (SIL Open Font License)
