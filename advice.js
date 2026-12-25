// 11 種事故的損防、緊急減損與理賠蒐證建議，中英對照。內容為一般性建議，不針對特定案場或契約
export const COLUMNS = [
  { id: 'loss', zh: '損防建議', en: 'Loss Control' },
  { id: 'mitigation', zh: '緊急減損措施', en: 'Emergency Mitigation' },
  { id: 'evidence', zh: '理賠蒐證重點', en: 'Claims Evidence Checklist' },
];
const row = (zh, en) => ({ zh: { loss: zh[0], mitigation: zh[1], evidence: zh[2] }, en: { loss: en[0], mitigation: en[1], evidence: en[2] } });

export const ADVICE = {
  typhoonInc: row([
    ['建議於颱風季前完成繫纜、錨定與連接件的張力及腐蝕檢查，剩餘強度偏低者優先更換', '建議針對迎風側外緣浮台加密連接件與繫纜，並複核模組壓塊扭力', '建議預留足夠的電纜餘長，並以氣象預警分級啟動停機與撤離程序'],
    ['在風勢與水域安全確認前，建議勿派員登上浮島', '建議先切離直流與交流側電源，再處理漂移與堆疊的浮台，避免日照恢復後短路起火', '建議以臨時繫纜固定仍漂移的浮島，並攔收漂散模組以降低二次撞擊'],
    ['保存事發前後的風速、風向與水位紀錄，並註明測站位置與高度', '以空拍正射影像記錄浮島位移、翻覆與堆疊位置，標示拍攝時間', '保留斷裂的連接件、繫纜與錨定樣本，並附最近一次維護與張力紀錄'],
  ], [
    ['Consider completing tension and corrosion checks on mooring lines, anchors and connectors before typhoon season, replacing low-strength items first', 'Consider adding connectors and moorings along the windward perimeter and re-checking module clamp torque', 'Consider allowing adequate cable slack and tying shutdown and evacuation steps to graded weather alerts'],
    ['Avoid sending crews onto the islands until wind and water conditions are confirmed safe', 'Isolate DC and AC sources before handling drifting or stacked floats, to reduce short-circuit fires when sunlight returns', 'Secure drifting islands with temporary lines and recover loose modules to limit secondary impact'],
    ['Preserve wind speed, direction and water level records before and after the event, noting station location and height', 'Capture time-stamped aerial orthophotos of displaced, overturned and stacked floats', 'Retain failed connectors, lines and anchor samples together with the latest maintenance and tension records'],
  ]),
  fireInc: row([
    ['建議定期以紅外線熱影像檢查接頭與熱斑，並留存改善紀錄', '建議在浮島間與組串間保留防火間隔，並評估採用耐燃等級較高的浮筒與模組', '建議建立動火許可制度，並與消防單位演練水上直流電火災的搶救方式'],
    ['建議立即啟動快速關斷並切離起火區組串，日照下仍應視為帶電', '建議由船艇或岸側以絕緣水霧控制下風處延燒，人員保持在上風側', '火勢撲滅後建議安排監看，留意復燃與浮筒失去浮力後的下沉'],
    ['封鎖起火點並保持原狀，待原因調查人員取樣後再清理', '匯出 Inverter 與監控系統的告警、絕緣電阻及電弧偵測紀錄', '記錄燒毀、煙燻與未受損模組的分界，並保留消防出勤與動火許可文件'],
  ], [
    ['Consider regular infrared inspection of connectors and hot spots, with corrective actions on file', 'Consider fire breaks between islands and strings, and higher fire-resistance floats and modules', 'Consider a hot-work permit system and joint drills with the fire service on DC fires over water'],
    ['Trigger rapid shutdown and isolate the affected strings at once; treat modules as live while there is daylight', 'Control downwind spread with insulated water mist from boats or shore, keeping people upwind', 'Arrange a fire watch after extinguishment for re-ignition and for floats sinking as buoyancy is lost'],
    ['Cordon off the point of origin and leave it undisturbed until investigators have taken samples', 'Export inverter and monitoring alarms, insulation resistance and arc detection logs', 'Record the boundary between burnt, smoke-affected and undamaged modules, and keep fire service and hot-work permit documents'],
  ]),
  impactInc: row([
    ['建議規範空拍機、吊掛與船舶作業的禁行範圍，並事前審查吊掛計畫', '建議於水域外緣設置攔污索或防撞設施，降低漂流物直接撞擊', '建議於浮島外緣與航道設置警示燈號，並定期清除上游漂流物'],
    ['建議先隔離受撞組串並量測對地絕緣，再安排人員靠近', '建議對進水浮筒加裝臨時浮力，避免牽引相鄰浮台', '建議立即停止相關吊掛或航行作業，並固定或移除撞擊物'],
    ['保留撞擊物與其重量、來源及操作紀錄，釐清責任歸屬', '拍攝撞擊點、受力方向與裂紋形態，並附比例尺', '蒐集監視影像、船舶航跡、吊掛計畫與現場人員陳述'],
  ], [
    ['Consider exclusion zones for drones, lifting and vessels, with lift plans reviewed in advance', 'Consider debris booms or fenders along the perimeter to reduce direct impact from floating objects', 'Consider warning lights at island edges and channels, and routine removal of upstream debris'],
    ['Isolate the struck strings and test insulation to earth before crews approach', 'Add temporary buoyancy to flooded floats so they do not pull down adjacent units', 'Stop the related lifting or navigation work at once and secure or remove the object'],
    ['Retain the striking object with its weight, origin and operating records to support liability review', 'Photograph the point of impact, direction of force and crack pattern with a scale reference', 'Collect CCTV footage, vessel tracks, lift plans and statements from people on site'],
  ]),
  hailInc: row([
    ['建議依當地降雹紀錄評估玻璃厚度與耐撞等級', '建議訂閱劇烈天氣預警，並預先規劃備品與檢測廠商名單', '建議於完工時建立 EL 影像基準，作為日後比對隱裂的依據'],
    ['建議先隔離玻璃破裂的組串，降低受潮後的漏電與電弧風險', '建議以防水措施暫時覆蓋破裂模組，並限制人員接觸', '建議以抽樣 EL 或熱影像界定疑似隱裂範圍，再決定更換順序'],
    ['保存冰雹實體照片與直徑量測，並附氣象雷達或觀測紀錄', '逐片登錄破裂模組序號與位置，並與未破裂但待測的模組分開列冊', '保留 EL 影像、抽樣方法與判讀標準，並與完工基準比對'],
  ], [
    ['Consider local hail records when selecting glass thickness and impact rating', 'Consider severe weather alerts together with a pre-arranged list of spares and test contractors', 'Consider taking baseline EL images at handover for later comparison of micro-cracks'],
    ['Isolate strings with broken glass first, to reduce leakage and arcing once moisture enters', 'Cover broken modules temporarily with weatherproof protection and limit contact by personnel', 'Use sampled EL or thermal imaging to define the suspected micro-crack area before setting replacement priority'],
    ['Keep photographs and diameter measurements of hailstones, with radar or weather observations', 'Log serial number and position of each broken module, listed separately from unbroken modules awaiting tests', 'Retain EL images, sampling method and acceptance criteria, compared with the handover baseline'],
  ]),
  quakeInc: row([
    ['建議確認岸上設備的耐震錨固，並複核管線與電纜的柔性接頭', '建議將池水晃動納入繫纜與錨定設計檢核', '建議評估堤岸與池底土壤液化潛勢，並規劃監測點'],
    ['建議先確認堤岸與結構安全，再進入 PV Station', '建議在設備檢查完成前保持斷電，復電前測試絕緣與保護電驛', '若有絕緣油洩漏，建議立即圍堵並移除火源'],
    ['保存地震報告與鄰近測站的加速度紀錄', '記錄設備位移、錨栓破壞與套管裂損，並量測傾斜度', '比對震前竣工圖與測量資料，區分本次損壞與既有沉陷'],
  ], [
    ['Consider confirming seismic anchorage of onshore equipment and flexible joints on conduits and cables', 'Consider including reservoir sloshing in mooring and anchor design checks', 'Consider assessing liquefaction potential of the bank and reservoir bed, with monitoring points'],
    ['Confirm the bank and structures are safe before entering the PV Station', 'Keep equipment de-energised until inspected, and test insulation and protection relays before restoring power', 'Contain any insulating oil leak at once and remove ignition sources'],
    ['Preserve earthquake reports and acceleration records from nearby stations', 'Record equipment displacement, anchor bolt failure and bushing cracks, and measure tilt', 'Compare with pre-event as-built drawings and surveys to separate new damage from earlier settlement'],
  ]),
  mooringInc: row([
    ['建議以水下檢查掌握繫纜腐蝕、磨耗與錨塊位移，並設定汰換門檻', '建議設置張力或位移監測，並在超過警戒值時通知值班人員', '建議檢討單組失效後的載重轉移，避免鄰近繫纜連鎖失效'],
    ['建議以臨時繫纜或工作船先穩定漂移側，再處理斷纜', '建議在電纜餘長用盡前切離該浮島，避免電纜拉斷造成對地故障', '建議暫停該浮島上的作業，直到剩餘繫纜張力確認在容量內'],
    ['保留斷裂繫纜兩端與接頭，避免切割或清洗斷口', '記錄錨塊座標、浮島位移量與事發時的風速水位', '調閱設計容量計算、材質證明與歷次檢查紀錄'],
  ], [
    ['Consider underwater surveys of line corrosion, wear and anchor movement, with defined replacement limits', 'Consider tension or position monitoring that alerts duty staff when thresholds are exceeded', 'Consider reviewing load transfer after a single failure, to avoid progressive loss of adjacent lines'],
    ['Stabilise the drifting side with temporary lines or a workboat before handling failed lines', 'Isolate the island before cable slack runs out, so a pulled cable does not cause an earth fault', 'Suspend work on the island until remaining line tension is confirmed within capacity'],
    ['Retain both ends of failed lines and fittings, without cutting or cleaning the fracture surface', 'Record anchor coordinates, island displacement, and wind and water level at the time', 'Obtain design capacity calculations, material certificates and past inspection records'],
  ]),
  cableInc: row([
    ['建議選用符合浸水條件的接頭與電纜，並避免接頭長時間泡水', '建議持續監測對地絕緣電阻，並設定逐級警報', '建議定期檢查電纜固定點與外被磨損，特別是上岸段'],
    ['建議先切離故障迴路並上鎖掛牌，再進行絕緣量測', '建議逐串隔離以恢復其餘組串發電，縮小停機範圍', '建議保持接地保護投入，勿以旁路方式強行送電'],
    ['保留進水接頭與電纜樣本，封存並標示位置', '匯出絕緣電阻趨勢與跳脫時間紀錄，說明劣化是漸進或突發', '蒐集施工壓接紀錄、材料規格與水質檢測結果'],
  ], [
    ['Consider connectors and cables rated for immersion, and keep connectors out of standing water', 'Consider continuous insulation resistance monitoring with staged alarms', 'Consider periodic checks of cable supports and sheath wear, especially at the shore landing'],
    ['Isolate the faulty circuit with lockout and tagout before insulation testing', 'Isolate strings one by one to restore the rest and narrow the outage', 'Keep earth fault protection in service and do not bypass it to force re-energisation'],
    ['Retain water-damaged connectors and cable samples, sealed and labelled by location', 'Export insulation resistance trends and trip times to show gradual or sudden deterioration', 'Collect crimping records, material specifications and water quality results'],
  ]),
  lightningInc: row([
    ['建議定期檢查突波保護器狀態指示，失效時儘速更換', '建議複核接地電阻與等電位連結，並於雷雨季前完成量測', '建議縮小直流迴路面積，降低感應突波'],
    ['雷雨解除前建議勿進入案場或接觸金屬件', '建議逐台檢測 Inverter 與突波保護器後再併聯', '建議檢查直擊點周邊浮筒是否有殘留悶燒'],
    ['取得落雷定位資料，包含時間、距離與電流峰值', '保留損壞的突波保護器、電路板與旁路二極體，並拍攝燒痕', '匯出 Inverter 故障碼與事件時間，與落雷時間比對'],
  ], [
    ['Consider routine checks of surge protective device indicators, replacing failed units promptly', 'Consider verifying earthing resistance and equipotential bonding before the storm season', 'Consider reducing DC loop area to limit induced surges'],
    ['Stay off site and away from metalwork until the storm has cleared', 'Test each inverter and surge protective device before reconnecting to the grid', 'Check floats around the strike point for smouldering'],
    ['Obtain lightning location data including time, distance and peak current', 'Retain failed surge protective devices, circuit boards and bypass diodes, and photograph burn marks', 'Export inverter fault codes and event times for comparison with the strike time'],
  ]),
  stationInc: row([
    ['建議將關鍵設備墊高至設計洪水位以上，並設置防水閘門', '建議定期執行變壓器油中氣體分析與保護電驛測試', '建議評估備援變壓器或移動式設備的調度方案，縮短停機時間'],
    ['淹水前建議完成停電，避免帶電泡水造成電弧', '退水後建議先清洗、乾燥並測試絕緣，再評估復電', '變壓器故障時建議維持隔離、監測油溫並圍堵洩漏'],
    ['標示最高水痕並量測離地高度，逐項拍攝設備銘牌與泡水深度', '匯出保護電驛事件紀錄、故障波形與停電時間', '保存油樣與檢測報告，並記錄修復工期與替代設備交期'],
  ], [
    ['Consider raising critical equipment above design flood level and fitting flood barriers', 'Consider routine dissolved gas analysis of transformer oil and testing of protection relays', 'Consider arrangements for a standby transformer or mobile equipment to shorten the outage'],
    ['De-energise before flooding where possible, to avoid arcing in submerged live equipment', 'After the water recedes, clean, dry and test insulation before considering re-energisation', 'For transformer faults, keep the unit isolated, monitor oil temperature and contain leaks'],
    ['Mark and measure the highest water line, and photograph nameplates and immersion depth item by item', 'Export relay event records, fault waveforms and outage times', 'Keep oil samples and test reports, and record repair duration and lead time for replacements'],
  ]),
  theftInc: row([
    ['建議強化圍籬、照明與影像監控，並涵蓋水域出入口', '建議對電纜與組串設置斷線告警，並串接值班通報', '建議降低現場備料存量，並登錄模組序號'],
    ['建議先確認斷口是否帶電並完成隔離，再進場清點', '建議臨時封閉入侵路徑並加派巡查，避免再次失竊', '建議包覆外露斷口，防止日出後產生電弧'],
    ['儘速報案並取得受理證明，保留監視影像原始檔', '逐項列出失竊數量、序號、位置與採購憑證', '保存發電量曲線與告警時間，協助推定失竊時點'],
  ], [
    ['Consider stronger fencing, lighting and video surveillance, including access from the water', 'Consider open-circuit alarms on cables and strings linked to duty staff', 'Consider limiting spare material on site and registering module serial numbers'],
    ['Confirm whether cut ends are live and isolate them before entering to take stock', 'Close the intrusion route temporarily and add patrols to prevent a repeat', 'Insulate exposed cable ends to prevent arcing after sunrise'],
    ['Report to the police promptly, obtain a case reference and keep original video files', 'List stolen quantities, serial numbers, locations and proof of purchase item by item', 'Preserve generation curves and alarm times to help establish when the theft occurred'],
  ]),
  drawInc: row([
    ['建議與水庫或埤塘管理單位約定洩降速率與通知時限', '建議調查池底地形並清除突起物，降低觸底時的高低差', '建議選用可容許低水位擺盪的連接件與繫纜長度'],
    ['建議在觸底前切離電源，並協調暫停洩水', '建議在池底與堤岸穩定性確認前，避免人員或重機進入', '回水前建議先檢查浮筒破損與繫纜纏繞，避免再次拉扯'],
    ['保存水位曲線、閘門操作紀錄與通知往來文件', '以空拍與測量記錄觸底位置、池底高程與浮台變形', '區分連接件撕裂、模組扭曲與電纜受拉，逐單元列冊'],
  ], [
    ['Consider agreeing drawdown rate and notice periods with the reservoir operator', 'Consider surveying the bed and removing high spots to reduce uneven grounding', 'Consider connectors and line lengths that tolerate movement at low water'],
    ['Isolate power before the floats ground and request a pause in drawdown', 'Keep people and heavy plant out until the bed and bank are confirmed stable', 'Check for float damage and tangled lines before refilling, to avoid further strain'],
    ['Preserve water level curves, gate operation logs and notification correspondence', 'Record grounding locations, bed levels and float deformation by aerial and ground survey', 'List torn connectors, twisted modules and strained cables separately, unit by unit'],
  ]),
};
// 供蒐證清冊、簡報及報告共用，數量採事故當時的案場設定。
export function plantScale(plant, lang) {
  const { config, totalPanels, mwp, inverters, pvStations } = plant.summary ?? plant;
  const n = totalPanels.toLocaleString('en-US'), capacity = mwp.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 6 });
  if (lang === 'en') {
    const label = (v, word) => `${v} ${word}${v === 1 ? '' : 's'}`;
    return `${capacity} MWp, ${label(config.islands, 'island')}, ${n} modules, ${label(inverters, 'inverter')}, ${label(pvStations, 'PV station')}`;
  }
  return `${capacity} MWp、${config.islands} 座浮島、${n} 片模組、${inverters} 台變流器、${pvStations} 座岸上電站`;
}
export function adviceFor(inc, lang, plant) {
  const a = ADVICE[inc]?.[lang === 'en' ? 'en' : 'zh'] ?? null;
  if (!a || !plant) return a;
  const scale = plantScale(plant, lang);
  const inventory = lang === 'en' ? `Check equipment IDs against the plant inventory (${scale}).` : `請依案場清冊（${scale}）核對設備編號。`;
  return { ...a, inventory };
}
