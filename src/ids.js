// Единый реестр структур: id | русское название | латинское название | система | опции
// Опции: d=<сцена разреза>, p=<родитель>, pair (парная), a=<синонимы для поиска>
export const SYSTEMS = {
  skin:      { ru: 'Покровная',              lat: 'Integumentum commune',            color: '#D9A58A' },
  bone:      { ru: 'Скелетная',              lat: 'Systema skeletale',               color: '#E4DCC8' },
  muscle:    { ru: 'Мышечная',               lat: 'Systema musculare',               color: '#9E3B3E' },
  cardio:    { ru: 'Сердечно-сосудистая',    lat: 'Systema cardiovasculare',         color: '#D9383A' },
  resp:      { ru: 'Дыхательная',            lat: 'Systema respiratorium',           color: '#C97E88' },
  neuro:     { ru: 'Нервная',                lat: 'Systema nervosum',                color: '#E5C158' },
  digest:    { ru: 'Пищеварительная',        lat: 'Systema digestorium',             color: '#C98A5E' },
  urinary:   { ru: 'Мочевыделительная',      lat: 'Systema urinarium',               color: '#A8584C' },
  endolymph: { ru: 'Эндокринная и лимфатическая', lat: 'Systema endocrinum et lymphoideum', color: '#7FB58A' },
};

export const DETAILS = {
  heart:   { ru: 'Сердце в разрезе',              lat: 'Cor',                 of: ['heart'] },
  brain:   { ru: 'Головной мозг в разрезе',       lat: 'Encephalon',          of: ['cerebrum', 'cerebellum', 'brainstem', 'pituitary', 'pineal'] },
  lung:    { ru: 'Лёгкое и альвеолы',             lat: 'Pulmo',               of: ['lung-r-sup', 'lung-r-mid', 'lung-r-inf', 'lung-l-sup', 'lung-l-inf', 'bronchi-main', 'bronchi-lobar'] },
  kidney:  { ru: 'Почка и нефрон',                lat: 'Ren',                 of: ['kidney-r', 'kidney-l'] },
  stomach: { ru: 'Желудок в разрезе',             lat: 'Gaster',              of: ['stomach'] },
  spine:   { ru: 'Сегмент позвоночника',          lat: 'Segmentum columnae vertebralis', of: ['vert-l', 'vert-t', 'vert-c', 'disc', 'spinal-cord'] },
  eye:     { ru: 'Глазное яблоко',                lat: 'Bulbus oculi',        of: ['eye', 'n-optic'] },
};

const T = `
skin | Кожа | Cutis | skin | a=кожный покров, эпидермис, дерма, силуэт

frontal | Лобная кость | Os frontale | bone | a=череп, лоб
parietal | Теменная кость | Os parietale | bone | pair; a=череп
temporal | Височная кость | Os temporale | bone | pair; a=череп, висок
occipital | Затылочная кость | Os occipitale | bone | a=череп, затылок
sphenoid | Клиновидная кость | Os sphenoidale | bone | a=череп, турецкое седло
zygomatic | Скуловая кость | Os zygomaticum | bone | pair; a=череп, скула
maxilla | Верхняя челюсть | Maxilla | bone | a=череп
nasal | Носовые кости | Ossa nasalia | bone | a=череп, нос
mandible | Нижняя челюсть | Mandibula | bone | a=череп
teeth | Зубы | Dentes | bone | a=резцы, клыки, моляры
hyoid | Подъязычная кость | Os hyoideum | bone
atlas | Атлант (C1) | Atlas | bone | a=первый шейный позвонок
axis | Осевой позвонок (C2) | Axis | bone | a=аксис, второй шейный позвонок, зубовидный отросток
vert-c | Шейные позвонки (C3–C7) | Vertebrae cervicales | bone | d=spine; a=шейный отдел, позвоночник
vert-t | Грудные позвонки (T1–T12) | Vertebrae thoracicae | bone | d=spine; a=грудной отдел, позвоночник
vert-l | Поясничные позвонки (L1–L5) | Vertebrae lumbales | bone | d=spine; a=поясничный отдел, позвоночник
sacrum | Крестец | Os sacrum | bone
coccyx | Копчик | Os coccygis | bone
disc | Межпозвонковые диски | Disci intervertebrales | bone | d=spine
sternum | Грудина | Sternum | bone | a=рукоятка, мечевидный отросток
rib-true | Истинные рёбра (I–VII) | Costae verae | bone | pair; a=ребро
rib-false | Ложные рёбра (VIII–X) | Costae spuriae | bone | pair; a=ребро
rib-floating | Колеблющиеся рёбра (XI–XII) | Costae fluctuantes | bone | pair; a=ребро
cartilage-costal | Рёберные хрящи | Cartilagines costales | bone | pair; a=рёберная дуга
clavicle | Ключица | Clavicula | bone | pair
scapula | Лопатка | Scapula | bone | pair
humerus | Плечевая кость | Humerus | bone | pair
radius | Лучевая кость | Radius | bone | pair
ulna | Локтевая кость | Ulna | bone | pair
carpals | Кости запястья | Ossa carpi | bone | pair; a=кисть, ладьевидная, полулунная
metacarpals | Пястные кости | Ossa metacarpi | bone | pair; a=кисть
phalanges-hand | Фаланги пальцев кисти | Ossa digitorum manus | bone | pair; a=пальцы, кисть
hip-bone | Тазовая кость | Os coxae | bone | pair; a=подвздошная, седалищная, лобковая, таз
femur | Бедренная кость | Femur | bone | pair; a=Os femoris
patella | Надколенник | Patella | bone | pair; a=коленная чашечка
tibia | Большеберцовая кость | Tibia | bone | pair
fibula | Малоберцовая кость | Fibula | bone | pair
talus | Таранная кость | Talus | bone | pair; a=стопа, предплюсна
calcaneus | Пяточная кость | Calcaneus | bone | pair; a=стопа, пятка, предплюсна
tarsals | Кости предплюсны (передний ряд) | Ossa tarsi | bone | pair; a=стопа, кубовидная, ладьевидная, клиновидные
metatarsals | Плюсневые кости | Ossa metatarsi | bone | pair; a=стопа
phalanges-foot | Фаланги пальцев стопы | Ossa digitorum pedis | bone | pair; a=стопа, пальцы
joint-shoulder | Плечевой сустав | Articulatio glenohumeralis | bone | pair; a=плечо
joint-elbow | Локтевой сустав | Articulatio cubiti | bone | pair; a=локоть
joint-wrist | Лучезапястный сустав | Articulatio radiocarpalis | bone | pair; a=запястье
joint-hip | Тазобедренный сустав | Articulatio coxae | bone | pair
joint-knee | Коленный сустав | Articulatio genus | bone | pair; a=мениск, крестообразная связка, колено
joint-ankle | Голеностопный сустав | Articulatio talocruralis | bone | pair; a=лодыжка
joint-si | Крестцово-подвздошный сустав | Articulatio sacroiliaca | bone | pair
symphysis | Лобковый симфиз | Symphysis pubica | bone

m-frontalis | Затылочно-лобная мышца | Musculus occipitofrontalis | muscle | a=апоневротический шлем, мимические мышцы
m-orb-oculi | Круговая мышца глаза | Musculus orbicularis oculi | muscle | pair; a=мимические мышцы
m-orb-oris | Круговая мышца рта | Musculus orbicularis oris | muscle | a=мимические мышцы
m-zygomaticus | Скуловые мышцы | Musculi zygomatici | muscle | pair; a=мимические мышцы
m-temporalis | Височная мышца | Musculus temporalis | muscle | pair; a=жевательные мышцы
m-masseter | Жевательная мышца | Musculus masseter | muscle | pair; a=жевательные мышцы
m-scm | Грудино-ключично-сосцевидная мышца | Musculus sternocleidomastoideus | muscle | pair; a=кивательная мышца
m-infrahyoid | Подподъязычные мышцы | Musculi infrahyoidei | muscle | pair
m-scalenes | Лестничные мышцы | Musculi scaleni | muscle | pair
m-splenius | Ременная мышца головы | Musculus splenius capitis | muscle | pair
m-trapezius | Трапециевидная мышца | Musculus trapezius | muscle | pair; a=трапеция
m-deltoid | Дельтовидная мышца | Musculus deltoideus | muscle | pair; a=дельта
m-pec-major | Большая грудная мышца | Musculus pectoralis major | muscle | pair
m-pec-minor | Малая грудная мышца | Musculus pectoralis minor | muscle | pair
m-serratus | Передняя зубчатая мышца | Musculus serratus anterior | muscle | pair
m-intercostals | Межрёберные мышцы | Musculi intercostales | muscle | pair
m-rectus-abd | Прямая мышца живота | Musculus rectus abdominis | muscle | pair; a=пресс
m-ext-oblique | Наружная косая мышца живота | Musculus obliquus externus abdominis | muscle | pair; a=пресс
m-int-oblique | Внутренняя косая мышца живота | Musculus obliquus internus abdominis | muscle | pair; a=пресс
m-transversus | Поперечная мышца живота | Musculus transversus abdominis | muscle | pair; a=пресс
linea-alba | Белая линия и влагалище прямой мышцы | Linea alba et vagina musculi recti abdominis | muscle
diaphragm | Диафрагма | Diaphragma | muscle | a=купол диафрагмы
m-latissimus | Широчайшая мышца спины | Musculus latissimus dorsi | muscle | pair
m-rhomboid | Ромбовидные мышцы | Musculi rhomboidei | muscle | pair
m-erector | Мышца, выпрямляющая позвоночник | Musculus erector spinae | muscle | pair; a=разгибатель спины
m-quad-lumb | Квадратная мышца поясницы | Musculus quadratus lumborum | muscle | pair
m-iliopsoas | Подвздошно-поясничная мышца | Musculus iliopsoas | muscle | pair
m-supraspinatus | Надостная мышца | Musculus supraspinatus | muscle | pair; a=вращательная манжета
m-infraspinatus | Подостная мышца | Musculus infraspinatus | muscle | pair; a=вращательная манжета, малая круглая
m-subscapularis | Подлопаточная мышца | Musculus subscapularis | muscle | pair; a=вращательная манжета
m-teres-major | Большая круглая мышца | Musculus teres major | muscle | pair
m-pelvic-floor | Мышца, поднимающая задний проход | Musculus levator ani | muscle | a=тазовое дно
m-biceps | Двуглавая мышца плеча | Musculus biceps brachii | muscle | pair; a=бицепс
m-brachialis | Плечевая мышца | Musculus brachialis | muscle | pair
m-triceps | Трёхглавая мышца плеча | Musculus triceps brachii | muscle | pair; a=трицепс
m-brachiorad | Плечелучевая мышца | Musculus brachioradialis | muscle | pair
m-forearm-flex | Сгибатели предплечья | Musculi flexores antebrachii | muscle | pair
m-forearm-ext | Разгибатели предплечья | Musculi extensores antebrachii | muscle | pair
m-hand | Мышцы кисти (тенар и гипотенар) | Musculi manus | muscle | pair; a=тенар, гипотенар
m-glut-max | Большая ягодичная мышца | Musculus gluteus maximus | muscle | pair; a=ягодицы
m-glut-med | Средняя ягодичная мышца | Musculus gluteus medius | muscle | pair; a=ягодицы
m-tfl | Напрягатель широкой фасции и подвздошно-большеберцовый тракт | Musculus tensor fasciae latae | muscle | pair
m-sartorius | Портняжная мышца | Musculus sartorius | muscle | pair
m-rectus-fem | Прямая мышца бедра | Musculus rectus femoris | muscle | pair; a=квадрицепс, четырёхглавая
m-vastus-lat | Латеральная широкая мышца бедра | Musculus vastus lateralis | muscle | pair; a=квадрицепс, четырёхглавая
m-vastus-med | Медиальная широкая мышца бедра | Musculus vastus medialis | muscle | pair; a=квадрицепс, четырёхглавая
m-adductors | Приводящие мышцы бедра | Musculi adductores | muscle | pair
m-gracilis | Тонкая мышца | Musculus gracilis | muscle | pair
m-biceps-fem | Двуглавая мышца бедра | Musculus biceps femoris | muscle | pair; a=бицепс бедра
m-semitend | Полусухожильная и полуперепончатая мышцы | Musculi semitendinosus et semimembranosus | muscle | pair; a=задняя поверхность бедра
m-gastrocnemius | Икроножная мышца | Musculus gastrocnemius | muscle | pair; a=икры
m-soleus | Камбаловидная мышца | Musculus soleus | muscle | pair
achilles | Пяточное (ахиллово) сухожилие | Tendo calcaneus | muscle | pair; a=ахилл
m-tib-ant | Передняя большеберцовая мышца | Musculus tibialis anterior | muscle | pair
m-fibularis | Малоберцовые мышцы | Musculi fibulares | muscle | pair
m-foot | Короткие мышцы стопы | Musculi pedis | muscle | pair

heart | Сердце | Cor | cardio | d=heart
pericardium | Перикард | Pericardium | cardio | a=околосердечная сумка
coronary | Венечные артерии | Arteriae coronariae | cardio | d=heart; a=коронарные артерии
aorta-arch | Восходящая аорта и дуга аорты | Aorta ascendens et arcus aortae | cardio
aorta-thor | Грудная аорта | Aorta thoracica | cardio | a=нисходящая аорта
aorta-abd | Брюшная аорта | Aorta abdominalis | cardio | a=нисходящая аорта
brachiocephalic-a | Плечеголовной ствол | Truncus brachiocephalicus | cardio
carotid | Сонные артерии | Arteriae carotides | cardio | pair
vertebral-a | Позвоночная артерия | Arteria vertebralis | cardio | pair
cerebral-a | Артерии мозга и виллизиев круг | Circulus arteriosus cerebri | cardio
subclavian-a | Подключичная артерия | Arteria subclavia | cardio | pair
brachial-a | Подмышечная и плечевая артерии | Arteriae axillaris et brachialis | cardio | pair
radial-a | Лучевая и локтевая артерии | Arteriae radialis et ulnaris | cardio | pair; a=пульс
pulm-trunk | Лёгочный ствол и лёгочные артерии | Truncus pulmonalis et arteriae pulmonales | cardio
pulm-veins | Лёгочные вены | Venae pulmonales | cardio
intercostal-a | Задние межрёберные артерии | Arteriae intercostales posteriores | cardio | pair
celiac | Чревный ствол | Truncus coeliacus | cardio | a=печёночная артерия, селезёночная артерия
mesenteric-a | Брыжеечные артерии | Arteriae mesentericae | cardio
renal-a | Почечные артерии | Arteriae renales | cardio | pair
iliac-a | Подвздошные артерии | Arteriae iliacae | cardio | pair
femoral-a | Бедренная артерия | Arteria femoralis | cardio | pair
tibial-a | Подколенная и большеберцовые артерии | Arteriae poplitea et tibiales | cardio | pair
svc | Верхняя полая вена | Vena cava superior | cardio
ivc | Нижняя полая вена | Vena cava inferior | cardio
brachiocephalic-v | Плечеголовные вены | Venae brachiocephalicae | cardio | pair
jugular-v | Яремные вены | Venae jugulares | cardio | pair; a=ярёмные вены
subclavian-v | Подключичная вена | Vena subclavia | cardio | pair
arm-v | Поверхностные вены руки | Venae cephalica et basilica | cardio | pair; a=головная вена, основная вена
azygos | Непарная вена | Vena azygos | cardio
portal-v | Воротная вена | Vena portae hepatis | cardio
hepatic-v | Печёночные вены | Venae hepaticae | cardio
renal-v | Почечные вены | Venae renales | cardio | pair
iliac-v | Подвздошные вены | Venae iliacae | cardio | pair
femoral-v | Бедренная вена | Vena femoralis | cardio | pair
saphenous-v | Большая подкожная вена ноги | Vena saphena magna | cardio | pair
tibial-v | Подколенная и глубокие вены голени | Venae poplitea et tibiales | cardio | pair

nasal-cavity | Полость носа | Cavitas nasi | resp | a=носовые раковины
larynx | Гортань | Larynx | resp | a=голосовые связки, щитовидный хрящ, надгортанник
trachea | Трахея | Trachea | resp
bronchi-main | Главные бронхи | Bronchi principales | resp | d=lung; pair
bronchi-lobar | Долевые и сегментарные бронхи | Bronchi lobares et segmentales | resp | d=lung; pair
lung-r-sup | Верхняя доля правого лёгкого | Lobus superior pulmonis dextri | resp | d=lung; a=лёгкие
lung-r-mid | Средняя доля правого лёгкого | Lobus medius pulmonis dextri | resp | d=lung; a=лёгкие
lung-r-inf | Нижняя доля правого лёгкого | Lobus inferior pulmonis dextri | resp | d=lung; a=лёгкие
lung-l-sup | Верхняя доля левого лёгкого | Lobus superior pulmonis sinistri | resp | d=lung; a=лёгкие, сердечная вырезка
lung-l-inf | Нижняя доля левого лёгкого | Lobus inferior pulmonis sinistri | resp | d=lung; a=лёгкие
pleura | Плевра | Pleura | resp | pair

cerebrum | Большое полушарие мозга | Hemispherium cerebri | neuro | d=brain; pair; a=головной мозг, кора, извилины
cerebellum | Мозжечок | Cerebellum | neuro | d=brain
brainstem | Ствол мозга | Truncus encephali | neuro | d=brain; a=мост, продолговатый мозг, средний мозг
eye | Глазное яблоко | Bulbus oculi | neuro | d=eye; pair; a=глаз
n-optic | Зрительный нерв | Nervus opticus | neuro | d=eye; pair
nn-cranial | Черепные нервы (V и VII пары) | Nervi trigeminus et facialis | neuro | pair; a=тройничный нерв, лицевой нерв
n-vagus | Блуждающий нерв | Nervus vagus | neuro | pair; a=вагус
n-phrenic | Диафрагмальный нерв | Nervus phrenicus | neuro | pair
spinal-cord | Спинной мозг | Medulla spinalis | neuro | d=spine
cauda-equina | Конский хвост | Cauda equina | neuro
truncus-symp | Симпатический ствол | Truncus sympathicus | neuro | pair
plexus-brachial | Плечевое сплетение | Plexus brachialis | neuro | pair
n-median | Срединный нерв | Nervus medianus | neuro | pair
n-ulnar | Локтевой нерв | Nervus ulnaris | neuro | pair
n-radial | Лучевой нерв | Nervus radialis | neuro | pair
nn-intercostal | Межрёберные нервы | Nervi intercostales | neuro | pair
plexus-lumbosacral | Пояснично-крестцовое сплетение | Plexus lumbosacralis | neuro | pair
n-femoral | Бедренный нерв | Nervus femoralis | neuro | pair
n-sciatic | Седалищный нерв | Nervus ischiadicus | neuro | pair
n-tibial | Большеберцовый нерв | Nervus tibialis | neuro | pair
n-fibular | Общий малоберцовый нерв | Nervus fibularis communis | neuro | pair

tongue | Язык | Lingua | digest
salivary | Слюнные железы | Glandulae salivariae | digest | pair; a=околоушная железа
pharynx | Глотка | Pharynx | digest
esophagus | Пищевод | Oesophagus | digest
stomach | Желудок | Gaster | digest | d=stomach
duodenum | Двенадцатиперстная кишка | Duodenum | digest
jejunum | Тощая кишка | Jejunum | digest | a=тонкий кишечник
ileum | Подвздошная кишка | Ileum | digest | a=тонкий кишечник
caecum | Слепая кишка | Caecum | digest | a=толстый кишечник
appendix | Червеобразный отросток | Appendix vermiformis | digest | a=аппендикс
colon-asc | Восходящая ободочная кишка | Colon ascendens | digest | a=толстый кишечник
colon-trans | Поперечная ободочная кишка | Colon transversum | digest | a=толстый кишечник
colon-desc | Нисходящая ободочная кишка | Colon descendens | digest | a=толстый кишечник
colon-sigm | Сигмовидная кишка | Colon sigmoideum | digest | a=толстый кишечник
rectum | Прямая кишка | Rectum | digest | a=толстый кишечник
liver-r | Правая доля печени | Lobus hepatis dexter | digest | a=печень, Hepar
liver-l | Левая доля печени | Lobus hepatis sinister | digest | a=печень, Hepar
gallbladder | Жёлчный пузырь | Vesica biliaris | digest | a=желчный пузырь
bile-ducts | Жёлчные протоки | Ductus biliares | digest | a=желчные протоки, холедох
pancreas | Поджелудочная железа | Pancreas | digest
spleen | Селезёнка | Splen | digest | a=лимфоидный орган, Lien

kidney-r | Правая почка | Ren dexter | urinary | d=kidney; a=почки
kidney-l | Левая почка | Ren sinister | urinary | d=kidney; a=почки
adrenal | Надпочечник | Glandula suprarenalis | urinary | pair; a=адреналин, кортизол
ureter | Мочеточник | Ureter | urinary | pair
bladder | Мочевой пузырь | Vesica urinaria | urinary
urethra | Мочеиспускательный канал | Urethra | urinary | a=уретра

pituitary | Гипофиз | Hypophysis | endolymph | d=brain
pineal | Шишковидная железа | Glandula pinealis | endolymph | d=brain; a=эпифиз
thyroid | Щитовидная железа | Glandula thyroidea | endolymph
parathyroid | Паращитовидные железы | Glandulae parathyroideae | endolymph
thymus | Вилочковая железа (тимус) | Thymus | endolymph
ln-cervical | Шейные лимфоузлы | Nodi lymphoidei cervicales | endolymph | pair; a=лимфатические узлы
ln-axillary | Подмышечные лимфоузлы | Nodi lymphoidei axillares | endolymph | pair; a=лимфатические узлы
ln-inguinal | Паховые лимфоузлы | Nodi lymphoidei inguinales | endolymph | pair; a=лимфатические узлы
ln-mesenteric | Брыжеечные и поясничные лимфоузлы | Nodi lymphoidei mesenterici et lumbales | endolymph | a=лимфатические узлы
thoracic-duct | Грудной лимфатический проток | Ductus thoracicus | endolymph | a=млечная цистерна
lymph-vessels | Лимфатические сосуды конечностей | Vasa lymphatica | endolymph | pair

heart.ra | Правое предсердие | Atrium dextrum | cardio | p=heart
heart.rv | Правый желудочек | Ventriculus dexter | cardio | p=heart
heart.la | Левое предсердие | Atrium sinistrum | cardio | p=heart
heart.lv | Левый желудочек | Ventriculus sinister | cardio | p=heart
heart.septum-iv | Межжелудочковая перегородка | Septum interventriculare | cardio | p=heart
heart.septum-ia | Межпредсердная перегородка | Septum interatriale | cardio | p=heart; a=овальная ямка
heart.myocardium | Миокард | Myocardium | cardio | p=heart
heart.epicardium | Эпикард | Epicardium | cardio | p=heart
heart.valve-tricuspid | Трёхстворчатый клапан | Valva atrioventricularis dextra | cardio | p=heart; a=Valva tricuspidalis, трикуспидальный
heart.valve-mitral | Митральный клапан | Valva atrioventricularis sinistra | cardio | p=heart; a=Valva mitralis, двустворчатый
heart.valve-aortic | Аортальный клапан | Valva aortae | cardio | p=heart; a=полулунные заслонки
heart.valve-pulm | Клапан лёгочного ствола | Valva trunci pulmonalis | cardio | p=heart; a=лёгочный клапан
heart.papillary | Сосочковые мышцы | Musculi papillares | cardio | p=heart
heart.chordae | Сухожильные хорды | Chordae tendineae | cardio | p=heart
heart.coronary-l | Левая венечная артерия | Arteria coronaria sinistra | cardio | p=heart; a=коронарная артерия
heart.coronary-r | Правая венечная артерия | Arteria coronaria dextra | cardio | p=heart; a=коронарная артерия
heart.coronary-sinus | Венечный синус и вены сердца | Sinus coronarius et venae cordis | cardio | p=heart
heart.sa-node | Синусно-предсердный узел | Nodus sinuatrialis | cardio | p=heart; a=синусовый узел, водитель ритма
heart.av-node | Предсердно-желудочковый узел | Nodus atrioventricularis | cardio | p=heart; a=АВ-узел
heart.his | Пучок Гиса и его ножки | Fasciculus atrioventricularis | cardio | p=heart; a=проводящая система, волокна Пуркинье
heart.aorta | Восходящая аорта | Aorta ascendens | cardio | p=heart
heart.pulm-trunk | Лёгочный ствол | Truncus pulmonalis | cardio | p=heart
heart.svc | Верхняя полая вена (устье) | Vena cava superior | cardio | p=heart
heart.ivc | Нижняя полая вена (устье) | Vena cava inferior | cardio | p=heart
heart.pulm-veins | Лёгочные вены (устья) | Venae pulmonales | cardio | p=heart

brain.lobe-frontal | Лобная доля | Lobus frontalis | neuro | p=brain
brain.lobe-parietal | Теменная доля | Lobus parietalis | neuro | p=brain
brain.lobe-temporal | Височная доля | Lobus temporalis | neuro | p=brain
brain.lobe-occipital | Затылочная доля | Lobus occipitalis | neuro | p=brain
brain.gyrus-pre | Предцентральная извилина | Gyrus precentralis | neuro | p=brain; a=моторная кора
brain.gyrus-post | Постцентральная извилина | Gyrus postcentralis | neuro | p=brain; a=сенсорная кора
brain.cortex | Кора большого мозга | Cortex cerebri | neuro | p=brain; a=серое вещество
brain.white | Белое вещество полушария | Substantia alba cerebri | neuro | p=brain
brain.cingulate | Поясная извилина | Gyrus cinguli | neuro | p=brain; a=лимбическая система
brain.callosum | Мозолистое тело | Corpus callosum | neuro | p=brain
brain.fornix | Свод мозга | Fornix | neuro | p=brain
brain.thalamus | Таламус | Thalamus | neuro | p=brain
brain.hypothalamus | Гипоталамус | Hypothalamus | neuro | p=brain
brain.pituitary | Гипофиз | Hypophysis | neuro | p=brain
brain.pineal | Шишковидная железа | Glandula pinealis | neuro | p=brain; a=эпифиз
brain.hippocampus | Гиппокамп | Hippocampus | neuro | p=brain; a=память
brain.amygdala | Миндалевидное тело | Corpus amygdaloideum | neuro | p=brain; a=амигдала
brain.basal | Базальные ядра | Nuclei basales | neuro | p=brain; a=хвостатое ядро, скорлупа, бледный шар
brain.ventricle-lat | Боковой желудочек | Ventriculus lateralis | neuro | p=brain; a=ликвор
brain.ventricle-3 | Третий желудочек | Ventriculus tertius | neuro | p=brain
brain.ventricle-4 | Водопровод и четвёртый желудочек | Aqueductus mesencephali et ventriculus quartus | neuro | p=brain
brain.midbrain | Средний мозг | Mesencephalon | neuro | p=brain
brain.pons | Мост | Pons | neuro | p=brain; a=варолиев мост
brain.medulla | Продолговатый мозг | Medulla oblongata | neuro | p=brain
brain.cerebellum | Мозжечок (кора и древо жизни) | Cerebellum et arbor vitae | neuro | p=brain
brain.chiasm | Зрительный перекрёст | Chiasma opticum | neuro | p=brain

lung.pleura | Висцеральная плевра | Pleura visceralis | resp | p=lung
lung.parenchyma | Паренхима лёгкого | Parenchyma pulmonis | resp | p=lung; a=доли, дольки
lung.fissure | Междолевые щели | Fissurae interlobares | resp | p=lung
lung.bronchus-main | Главный бронх | Bronchus principalis | resp | p=lung
lung.bronchus-lobar | Долевые бронхи | Bronchi lobares | resp | p=lung
lung.bronchus-segm | Сегментарные бронхи | Bronchi segmentales | resp | p=lung
lung.bronchioles | Бронхиолы | Bronchioli | resp | p=lung
lung.cartilage | Хрящевые пластинки бронхов | Cartilagines bronchiales | resp | p=lung
lung.artery | Ветви лёгочной артерии | Rami arteriae pulmonalis | cardio | p=lung
lung.vein | Притоки лёгочных вен | Tributariae venarum pulmonalium | cardio | p=lung
lung.nodes | Лимфоузлы ворот лёгкого | Nodi lymphoidei bronchopulmonales | endolymph | p=lung
lung.bronchiole-term | Концевая бронхиола | Bronchiolus terminalis | resp | p=lung
lung.bronchiole-resp | Дыхательная бронхиола | Bronchiolus respiratorius | resp | p=lung
lung.smooth-muscle | Гладкие мышцы бронхиолы | Musculus spiralis bronchioli | resp | p=lung; a=бронхоспазм, астма
lung.alveolar-duct | Альвеолярный ход и мешочек | Ductus alveolaris et sacculus alveolaris | resp | p=lung
lung.alveoli | Альвеолы | Alveoli pulmonis | resp | p=lung; a=газообмен
lung.capillaries | Капиллярная сеть альвеол | Rete capillare alveolare | cardio | p=lung; a=газообмен
lung.barrier | Аэрогематический барьер | Septum interalveolare | resp | p=lung; a=сурфактант, альвеолоцит

kidney.capsule | Фиброзная капсула | Capsula fibrosa renis | urinary | p=kidney
kidney.cortex | Корковое вещество | Cortex renalis | urinary | p=kidney
kidney.pyramids | Почечные пирамиды (мозговое вещество) | Pyramides renales | urinary | p=kidney; a=Medulla renalis
kidney.columns | Почечные столбы | Columnae renales | urinary | p=kidney
kidney.papilla | Почечные сосочки | Papillae renales | urinary | p=kidney
kidney.calyx-minor | Малые чашечки | Calices renales minores | urinary | p=kidney
kidney.calyx-major | Большие чашечки | Calices renales majores | urinary | p=kidney
kidney.pelvis | Почечная лоханка | Pelvis renalis | urinary | p=kidney
kidney.ureter | Мочеточник | Ureter | urinary | p=kidney
kidney.artery | Почечная артерия и её ветви | Arteria renalis | cardio | p=kidney
kidney.vein | Почечная вена и её притоки | Vena renalis | cardio | p=kidney
kidney.arcuate | Междолевые и дуговые артерии | Arteriae interlobares et arcuatae | cardio | p=kidney
kidney.sinus-fat | Жировая клетчатка почечной пазухи | Corpus adiposum sinus renalis | urinary | p=kidney
kidney.glomerulus | Клубочек | Glomerulus | urinary | p=kidney; a=нефрон, фильтрация
kidney.bowman | Капсула клубочка (Боумена) | Capsula glomerularis | urinary | p=kidney; a=нефрон
kidney.arterioles | Приносящая и выносящая артериолы | Arteriolae glomerulares afferens et efferens | cardio | p=kidney; a=нефрон, ренин
kidney.tubule-prox | Проксимальный каналец | Tubulus proximalis | urinary | p=kidney; a=нефрон, реабсорбция
kidney.loop | Петля нефрона (Генле) | Ansa nephroni | urinary | p=kidney; a=нефрон
kidney.tubule-dist | Дистальный каналец | Tubulus distalis | urinary | p=kidney; a=нефрон
kidney.duct | Собирательная трубочка | Tubulus renalis colligens | urinary | p=kidney; a=нефрон
kidney.vasa-recta | Околоканальцевые капилляры и прямые сосуды | Vasa recta | cardio | p=kidney; a=нефрон

stomach.cardia | Кардия | Cardia | digest | p=stomach; a=кардиальная часть
stomach.fundus | Дно желудка | Fundus gastricus | digest | p=stomach
stomach.body | Тело желудка | Corpus gastricum | digest | p=stomach
stomach.antrum | Привратниковая пещера | Antrum pyloricum | digest | p=stomach; a=антральный отдел
stomach.pylorus | Привратник и его сфинктер | Pylorus et musculus sphincter pylori | digest | p=stomach
stomach.esophagus | Брюшная часть пищевода | Pars abdominalis oesophagi | digest | p=stomach
stomach.duodenum | Луковица двенадцатиперстной кишки | Ampulla duodeni | digest | p=stomach
stomach.rugae | Складки слизистой оболочки | Plicae gastricae | digest | p=stomach
stomach.curv-minor | Малая кривизна | Curvatura minor | digest | p=stomach
stomach.curv-major | Большая кривизна | Curvatura major | digest | p=stomach
stomach.vessels | Желудочные артерии и вены | Arteriae et venae gastricae | cardio | p=stomach
stomach.serosa | Серозная оболочка | Tunica serosa | digest | p=stomach
stomach.muscle-long | Продольный слой мышечной оболочки | Stratum longitudinale | digest | p=stomach
stomach.muscle-circ | Круговой слой мышечной оболочки | Stratum circulare | digest | p=stomach
stomach.muscle-obl | Косые волокна | Fibrae obliquae | digest | p=stomach
stomach.submucosa | Подслизистая основа | Tela submucosa | digest | p=stomach
stomach.mucosa | Слизистая оболочка | Tunica mucosa | digest | p=stomach
stomach.glands | Желудочные железы и ямочки | Glandulae et foveolae gastricae | digest | p=stomach; a=соляная кислота, пепсин

spine.body | Тело позвонка | Corpus vertebrae | bone | p=spine
spine.spongiosa | Губчатое вещество тела позвонка | Substantia spongiosa | bone | p=spine; a=костный мозг
spine.arch | Дуга позвонка | Arcus vertebrae | bone | p=spine; a=ножка дуги, пластинка дуги
spine.spinous | Остистый отросток | Processus spinosus | bone | p=spine
spine.transverse | Поперечные отростки | Processus transversi | bone | p=spine
spine.facet | Дугоотростчатые суставы | Articulationes zygapophysiales | bone | p=spine; a=суставные отростки, фасеточные суставы
spine.endplate | Замыкательная хрящевая пластинка | Lamina cartilaginea corporis vertebrae | bone | p=spine
spine.annulus | Фиброзное кольцо | Anulus fibrosus | bone | p=spine; a=межпозвонковый диск
spine.nucleus | Пульпозное ядро | Nucleus pulposus | bone | p=spine; a=межпозвонковый диск, грыжа
spine.lig-ant | Передняя продольная связка | Ligamentum longitudinale anterius | bone | p=spine
spine.lig-post | Задняя продольная связка | Ligamentum longitudinale posterius | bone | p=spine
spine.lig-flavum | Жёлтые связки | Ligamenta flava | bone | p=spine
spine.lig-inter | Межостистые и надостистая связки | Ligamenta interspinalia et supraspinale | bone | p=spine
spine.dura | Твёрдая мозговая оболочка | Dura mater spinalis | neuro | p=spine; a=эпидуральное пространство
spine.csf | Подпаутинное пространство | Spatium subarachnoideum | neuro | p=spine; a=ликвор, спинномозговая жидкость
spine.cord-white | Белое вещество спинного мозга | Substantia alba medullae spinalis | neuro | p=spine
spine.cord-grey | Серое вещество спинного мозга | Substantia grisea medullae spinalis | neuro | p=spine; a=рога спинного мозга
spine.root-ant | Передний корешок | Radix anterior | neuro | p=spine; a=двигательный корешок
spine.root-post | Задний корешок | Radix posterior | neuro | p=spine; a=чувствительный корешок
spine.ganglion | Спинномозговой ганглий | Ganglion sensorium nervi spinalis | neuro | p=spine
spine.nerve | Спинномозговой нерв | Nervus spinalis | neuro | p=spine
spine.vessels | Сосуды сегмента | Vasa spinalia | cardio | p=spine

eye.cornea | Роговица | Cornea | neuro | p=eye
eye.sclera | Склера | Sclera | neuro | p=eye
eye.conjunctiva | Конъюнктива и лимб | Tunica conjunctiva et limbus corneae | neuro | p=eye
eye.choroid | Сосудистая оболочка | Choroidea | neuro | p=eye; a=хориоидея
eye.iris | Радужка | Iris | neuro | p=eye
eye.pupil | Зрачок | Pupilla | neuro | p=eye
eye.ciliary | Ресничное тело | Corpus ciliare | neuro | p=eye; a=цилиарное тело
eye.zonule | Ресничный поясок | Zonula ciliaris | neuro | p=eye; a=цинновы связки
eye.lens | Хрусталик | Lens | neuro | p=eye; a=катаракта
eye.chamber | Передняя камера и водянистая влага | Camera anterior et humor aquosus | neuro | p=eye; a=глаукома
eye.vitreous | Стекловидное тело | Corpus vitreum | neuro | p=eye
eye.retina | Сетчатка | Retina | neuro | p=eye; a=палочки, колбочки
eye.macula | Жёлтое пятно | Macula lutea | neuro | p=eye; a=макула, центральная ямка
eye.disc | Диск зрительного нерва | Discus nervi optici | neuro | p=eye; a=слепое пятно
eye.nerve | Зрительный нерв | Nervus opticus | neuro | p=eye
eye.vessels | Центральные сосуды сетчатки | Arteria et vena centralis retinae | cardio | p=eye
eye.muscles | Наружные мышцы глаза | Musculi externi bulbi oculi | muscle | p=eye; a=прямые мышцы, косые мышцы
`;

export const IDS = {};
for (const line of T.split('\n')) {
  if (!line.trim()) continue;
  const [id, ru, lat, sys, opt = ''] = line.split('|').map(s => s.trim());
  const e = { id, ru, lat, sys, pair: false, detail: null, parent: null, alias: '' };
  for (const o of opt.split(';').map(s => s.trim()).filter(Boolean)) {
    if (o === 'pair') e.pair = true;
    else if (o.startsWith('d=')) e.detail = o.slice(2);
    else if (o.startsWith('p=')) e.parent = o.slice(2);
    else if (o.startsWith('a=')) e.alias = o.slice(2);
  }
  IDS[id] = e;
}
