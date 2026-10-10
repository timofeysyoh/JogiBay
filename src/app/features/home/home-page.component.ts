import { Component } from '@angular/core';

interface HomeNotification {
  readonly title: string;
  readonly body: string;
  readonly tone: 'blue' | 'orange' | 'violet' | 'green';
}

@Component({
  selector: 'app-home-page',
  imports: [],
  templateUrl: './home-page.component.html',
  styleUrls: ['./home-page.component.scss'],
})
export class HomePageComponent {
  protected readonly notifications: readonly HomeNotification[] = [
    { title: 'Demo Balance', body: 'Доступно для навчальної торгівлі без ризику реальних коштів.', tone: 'orange' },
    { title: 'Market Workspace', body: 'Графік, стакан заявок, лімітні ордери та історія угод в одному екрані.', tone: 'blue' },
    { title: 'Portfolio Control', body: 'Відстежуй позиції, середню ціну входу та результат по активам.', tone: 'violet' },
    { title: 'Risk Status', body: 'Контролюй демо-ризик і тримай позиції в межах власного плану.', tone: 'green' },
  ];
}
