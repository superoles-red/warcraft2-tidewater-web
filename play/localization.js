import {readJson} from './map-renderer.js';

const key = 'tidewater-language';
let language = 'en';
let data;
const russian = {
  'Double-tap a portrait to control a building.':'Нажмите дважды на портрет нужного здания, чтобы управлять им.',
  'Supply':'Запас еды', 'Used':'Занято',
  'Control groups':'Группы', 'Group {n}':'Группа {n}', 'Create group':'Создать группу',
  'Create group {n}?':'Создать группу {n}?', 'Disband group {n}?':'Распустить группу {n}?',
  'Create':'Создать', 'Disband':'Распустить',
  'Select your units or buildings first.':'Сначала выделите своих бойцов или здания.',
  'Tap + again to save this selection as group {n}.':'Нажмите + ещё раз, чтобы сохранить выделение в группе {n}.',
  'Tap a number to select the group. Tap a highlighted number to center the camera. Double-tap to disband.':'Нажмите на номер, чтобы выделить группу. Нажмите на подсвеченный номер, чтобы перейти к ней. Двойное нажатие — распустить.',
  'Only the shortcut will be removed.':'Исчезнет только кнопка группы.',
  'The group is inside a building or transport.':'Группа в здании или транспорте.',
  'Human Campaign':'Кампания людей', 'Orc Campaign':'Кампания орков',
  'Tides of Darkness':'Приливы Тьмы', 'Beyond the Dark Portal':'За Тёмным Порталом',
  '{total} missions':'{total} миссий', '{count} of {total} completed':'Пройдено {count} из {total}',
  'Completed':'Пройдено',
  'Campaign':'Кампания', 'Settings':'Настройки', 'Continue':'Продолжить', 'Back':'Назад', 'Close':'Закрыть',
  'Play':'Играть', 'Start':'Начать', 'Menu':'Меню', 'Game Menu':'Игровое меню',
  'Main Menu':'Главное меню', 'Restart':'Начать заново',
  'Level':'Уровень', 'Mana':'Мана', 'Unload {unit}':'Высадить: {unit}',
  'Restart the mission?':'Начать миссию заново?', 'Exit to the Main Menu?':'Выйти в главное меню?',
  'Progress in this battle will be replaced.':'Прогресс в этом сражении будет заменён.',
  'Progress in this battle will not be saved.':'Прогресс в этом сражении не сохранится.',
  'The previous battle will be replaced.':'Предыдущая игра будет заменена.',
  'This mission will start again.':'Миссия начнётся заново.',
  'Continue the game?':'Продолжить игру?', 'Start a new game?':'Начать новую игру?',
  'Objectives':'Цели миссии', 'Mission Objectives':'Цели миссии', 'Show every time':'Показывать каждый раз',
  'Sound':'Звук', 'Music':'Музыка', 'Sound effects':'Эффекты', 'Fog of war':'Туман войны',
  'Game speed':'Скорость игры', 'Slow':'Медленно', 'Medium':'Средне', 'Fast':'Быстро',
  'OK':'ОК', 'Cancel':'Отмена', 'Place':'Поставить', 'Buy':'Купить',
  'Cancel?':'Отменить?', 'Cancel construction?':'Отменить строительство?',
  'Cancel training?':'Отменить обучение?', 'Cancel research?':'Отменить исследование?',
  'Cancel upgrade?':'Отменить улучшение?', 'Progress':'Прогресс',
  'Gold':'Золото', 'Lumber':'Дерево', 'Oil':'Нефть', 'Food':'Еда', 'Gold left':'Осталось золота',
  'Oil left':'Осталось нефти',
  'Armor':'Броня', 'Damage':'Урон', 'Range':'Дальность', 'Sight':'Зрение', 'Speed':'Скорость', 'complete':'завершено',
  'Move':'Двигаться', 'Attack':'Атаковать', 'Stop':'Стоп', 'Repair':'Починить', 'Harvest':'Добывать',
  'Patrol':'Патрулировать', 'Stand ground':'Держать позицию', 'Return goods':'Доставить ресурсы',
  'Build Basic Structures':'Строить основные здания', 'Build Advanced Structures':'Строить особые здания',
  'Choose another site':'Выберите другое место', 'Choose a site, then tap Place':'Выберите место и нажмите «Поставить»',
  'Tap a target':'Нажмите на цель', 'Victory':'Победа', 'Defeat':'Поражение', 'Next Mission':'Следующая миссия',
  'Units defeated':'Убито врагов', 'Buildings destroyed':'Уничтожено строений', 'Units lost':'Потеряно бойцов',
  'Buildings lost':'Потеряно строений', 'Score':'Очки',
  'Language':'Язык', 'Yes':'Да', 'No':'Нет',
  'Story':'История', 'Introduction':'Вступление', 'Credits':'Об авторах', 'Demo':'Демо',
  'Media unavailable':'Не удалось открыть этот экран.',
  'Language unavailable':'Язык недоступен', 'Files':'Файлы', 'Share build':'Поделиться сборкой', 'About the game':'Об игре', 'Update':'Обновить',
  'An unofficial browser adaptation of Warcraft II: Battle.net Edition on the Tidewater engine. The controls, camera and menus are adapted for phones.':
    'Неофициальная браузерная адаптация Warcraft II: Battle.net Edition на движке Tidewater. Управление, камера и меню адаптированы для телефонов.',
  'Import your game ZIP once to play offline. The package provides the campaigns, graphics, compact audio and video, and the Russian translation.':
    'Для игры без интернета достаточно один раз импортировать ZIP. В пакете находятся кампании, графика, компактное аудио и видео и русский перевод.',
  'Warcraft II was created by Blizzard Entertainment. Thanks to the Tidewater and StormLib contributors, J. C. Fields for his MPQ work, and the FFmpeg team for its media tools.':
    'Warcraft II создала Blizzard Entertainment. Благодарим команды Tidewater и StormLib, Дж. К. Филдса за работу с MPQ и команду FFmpeg за инструменты обработки звука и видео.',
  'No scenarios match these filters.':'Нет сценариев с такими параметрами.',
  'Checking for updates…':'Проверяем обновления…', 'Loading mission…':'Загрузка миссии…',
  'Loading the game files…':'Загрузка файлов игры…',
  'Destroy your enemies':'Уничтожьте всех противников',
  'You have the latest version.':'Установлена последняя версия.',
  'The update is ready.':'Обновление готово.', 'Updates are unavailable right now.':'Не удалось проверить обновления.',
  'The update will apply when all open game windows are at the main menu.':
    'Обновление применится, когда во всех открытых окнах игры будет главное меню.',
  'Humans':'Люди', 'Orcs':'Орки',
  'Unable to load the mission':'Не удалось открыть миссию', 'Custom Scenario':'Сценарии',
  'Select Scenario':'Выбор сценария', 'All categories':'Все категории', 'Any size':'Любой размер',
  'Built-in':'Встроенные', 'Classic':'Классические', 'Expansion':'Дополнение',
  'Classic scenarios':'Сценарии оригинала', 'Expansion scenarios':'Сценарии дополнения',
  'Ladder':'Рейтинговые', 'Scenarios':'Сценарии',
  'Start Game':'Начать игру', 'Race':'Раса', 'Opponents':'Противники', 'Resources':'Ресурсы',
  'Terrain':'Местность', 'Starting units':'Начальные войска', 'Map default':'По умолчанию',
  'Human':'Люди', 'Orc':'Орки', 'Random':'Случайно', 'Low':'Мало', 'High':'Много',
  'Forest':'Лес', 'Winter':'Зима', 'Wasteland':'Пустошь', 'Swamp':'Болото',
  'One worker':'Один рабочий', 'Fixed starting positions':'Фиксированные стартовые позиции',
  'players':'игроков', 'Choose a scenario':'Выберите сценарий',
};

function preferred() {
  try { return localStorage.getItem(key) === 'ru' ? 'ru' : 'en'; }
  catch { return 'en'; }
}

export const currentLanguage = () => language;
export const translate = value => language === 'ru' ? russian[value] ?? data?.strings?.[value] ?? value : value;
export const unitLabel = (kind, fallback) => data?.units?.[kind] ?? translate(fallback);
export function commandReason(command) {
  if (!command?.reason) return '';
  const original = language === 'ru' ? data?.stats?.[command.reasonEntry ?? command.message] : null;
  return typeof original === 'string' && /[А-ЯЁ]/i.test(original)
    ? original.replace(/\p{Cc}/gu, '').trim() : translate(command.reason);
}
export function commandLabel(command) {
  if (command.op === 'cancel') return translate('Cancel');
  const entry = language === 'ru' ? data?.stats?.[command.string] : null;
  const label = typeof entry === 'string' && /[А-ЯЁ]/i.test(entry) && entry.length > 2
    ? entry.replace(/^[a-z]/, '') : translate(command.label);
  return label?.replace(/\s*\((?:[A-ZА-ЯЁ]|F(?:[1-9]|1[0-2])|Esc|Enter|Tab)\)(?=\s|$)/gi, '').trim();
}

export function missionLabel(mission) {
  return {...mission, ...data?.missions?.[mission.id]};
}

export async function setLanguage(value = preferred()) {
  const locale = value === 'ru' ? await readJson('./art/lang/ru/text.json') : null;
  data = locale;
  language = value;
  document.documentElement.lang = value;
  try { localStorage.setItem(key, value); } catch {}
}
