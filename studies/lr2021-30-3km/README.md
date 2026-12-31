# LR2021 해상 비교 · 2026-12-31

[비교 결과 및 가정](report.md) · [독립 검증](results.csv) · [경기정별 집계](boats.csv) · [시험별 집계](trials.csv)

30척이 3 km에서 6바이트를 1초마다 보내는 조건의 모의시험이다. 메시지를 놓친 경기정이 한 척이라도 있으면 해당 초는 실패로 집계한다. 보고서의 대역별 출력과 감도는 계산 입력값이다.

## 재현

저장소 루트에서 Node.js 20 이상과 Python 3, NumPy, SciPy를 사용한다. 시험 때 사용한 96개 감도 입력은 [sensitivity.csv](sensitivity.csv)에 고정했다. 원문 출처와 해당 감도를 적용한 한계는 보고서에 있다. 아래 명령은 임시 폴더에서 시나리오와 CSV를 생성한다.

```sh
study="$PWD/studies/lr2021-30-3km"
work=$(mktemp -d)
cd "$work"
node "$study/bank.mjs"
python3 "$study/sim.py"
diff "$study/results.csv" results.csv
```

두 대역은 같은 해상 손실과 페이딩 표본을 공유한다. 학습과 독립 검증은 서로 다른 난수 초기값을 사용한다. 대역별 전력·감도·패킷 시간과 채널 감지 가정은 [채택 설정](selected.csv)과 [시간 조건 비교](timing.csv)에 있다.
