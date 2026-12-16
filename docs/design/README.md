# ПрИС · Ночная смена 2.1

**[Скачать PDF](design-document.pdf)** · [Читать на GitHub](design-document.md) · [Играть](https://leonardower.github.io/itmo_mo_project-5sem__2026/prototype-v2/city.html) · [Интерфейс](design-system.md) · [Репозиторий МетОпт](https://github.com/leonardoWer/itmo_mo_project-5sem__2026)

## Материалы для проверки

Лев Левахин · поток 1.3 · ИСУ 343730<br>
Андрей Останин · поток 1.1 · ИСУ 466977

| Раздел | Содержание |
|---|---|
| [Требования](design-document.md#3-требования) и [матрица](design-document.md#матрица-трассируемости) | 8 функциональных и 7 нефункциональных требований, компоненты и проверки |
| [Связь с МетОпт](design-document.md#4-оптимизационная-задача-и-схема-решения) | Постановка, схема, соответствие методов и модулей |
| [IDEF0](design-document.md#5-бизнес-процессы-до-и-после-внедрения) | A-0 и A0 для обоих процессов |
| [C4](design-document.md#6-архитектура-c4) и [UML](design-document.md#7-uml) | Три уровня архитектуры, классы, объекты, последовательность и состояния |
| [Приёмка](design-document.md#10-качество-и-риски) | Команды запуска, результаты проверок и ограничения |

## Оглавление

- [1. Замысел](design-document.md#1-замысел)
- [2. Заинтересованные стороны](design-document.md#2-заинтересованные-стороны)
- [3. Требования](design-document.md#3-требования)
- [4. Оптимизационная задача и схема решения](design-document.md#4-оптимизационная-задача-и-схема-решения)
- [5. Бизнес-процессы до и после внедрения](design-document.md#5-бизнес-процессы-до-и-после-внедрения)
- [6. Архитектура C4](design-document.md#6-архитектура-c4)
- [7. UML](design-document.md#7-uml)
- [8. Данные и интерфейсы](design-document.md#8-данные-и-интерфейсы)
- [9. Игровой процесс](design-document.md#9-игровой-процесс)
- [10. Качество и риски](design-document.md#10-качество-и-риски)
- [11. План реализации и трассируемость](design-document.md#11-план-реализации-и-трассируемость)
- [12. Глоссарий и источники](design-document.md#12-глоссарий-и-источники)

## Рисунки

| Название | Редактируемый исходник |
|---|---|
| [Рисунок 1. Схема решения МетОпт](../diagrams/decomposition.png) | [Mermaid](../diagrams/decomposition.mmd) |
| [Рисунок 2. Ручное планирование A-0](fig/before-context.svg) | [draw.io](fig/before-context.drawio) |
| [Рисунок 3. Ручное планирование A0](fig/before-a0.svg) | [draw.io](fig/before-a0.drawio) |
| [Рисунок 4. Планирование в тренажёре A-0](fig/after-context.svg) | [draw.io](fig/after-context.drawio) |
| [Рисунок 5. Планирование в тренажёре A0](fig/after-a0.svg) | [draw.io](fig/after-a0.drawio) |
| [Рисунок 6. Контекст системы](fig/context.svg) | [PlantUML](fig/context.puml) |
| [Рисунок 7. Приложение и хранилище](fig/containers.svg) | [PlantUML](fig/containers.puml) |
| [Рисунок 8. Компоненты приложения «Город»](fig/components.svg) | [PlantUML](fig/components.puml) |
| [Рисунок 9. Классы расчётной модели](fig/classes.svg) | [PlantUML](fig/classes.puml) |
| [Рисунок 10. Экземпляры плана Литейного](fig/objects.svg) | [PlantUML](fig/objects.puml) |
| [Рисунок 11. От загрузки до подтверждения](fig/sequence.svg) | [PlantUML](fig/sequence.puml) |
| [Рисунок 12. Жизненный цикл района](fig/states.svg) | [PlantUML](fig/states.puml) |
| [Рисунок 13. Связи данных города и смены](fig/data.svg) | [PlantUML](fig/data.puml) |
| [Рисунок 14. Макет пульта](fig/screen.svg) | [PlantUML](fig/screen.puml) |
| [Рисунок 15. От решения по району до победы](fig/game.svg) | [PlantUML](fig/game.puml) |

## История версий

- [Первая редакция для города 2.1](https://github.com/leonardoWer/itmo_mo_project-5sem__2026/blob/12bb7b8/docs/design/README.md) - сценарий выпуска, взаимодействие, данные, состояния и приёмка
- 16.12.2026 - 12 разделов проекта, IDEF0, C4, UML, матрица требований и дополнительные проверки расчёта
