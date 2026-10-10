import { Component } from '@angular/core';

@Component({
  selector: 'app-settings-page',
  templateUrl: './settings-page.component.html',
  styleUrl: './settings-page.component.scss',
})
export class SettingsPageComponent {
  protected readonly interfaceSettings = [
    { title: 'Темна тема', value: 'Увімкнено', active: true },
    { title: 'Скляні картки', value: 'Біржовий стиль', active: true },
    { title: 'Компактний режим', value: 'Вимкнено', active: false },
  ];

  protected readonly tradingSettings = [
    { title: 'Режим торгівлі', value: 'Demo' },
    { title: 'Тип ордера', value: 'Market / Limit' },
    { title: 'Підтвердження угоди', value: 'Увімкнено' },
  ];
}
